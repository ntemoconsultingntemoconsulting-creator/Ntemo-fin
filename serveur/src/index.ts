/**
 * Cloud Functions de NTÊMO Fin : la seule porte d'accès au registre financier depuis le web.
 * Chaque appel : jeton vérifié par Firebase → périmètre déterminé par le rôle (acces.ts) →
 * lecture limitée à ce périmètre. Le navigateur ne parle jamais à PostgreSQL.
 *
 * Connexion au registre : variable REGISTRE_URL.
 * - Émulateur : serveur/.env.local (écrit par outils/pg-dev.ts).
 * - En ligne : secret Secret Manager (Cloud SQL), à brancher avec le passage au forfait Blaze.
 */
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { setGlobalOptions } from 'firebase-functions/v2/options';
import { AccesRefuse, emfDuGestionnaire, estAdminNtemo, lireJeton, perimetreFacturation, perimetreRegistre, peutSuperviser, type Jeton } from './acces.ts';
import { creerPool, type Pool } from './base.ts';
import { comptesEmf, detailOperation, operations, supervision, type FiltresOperations } from './lectures.ts';
import {
  cloturerJournee,
  etatJournee,
  importerReleve,
  justifierEcart,
  listeJournees,
  tresorerie,
  type LigneReleve,
  type Personne,
} from './rapprochement.ts';
import {
  annulerFacture,
  annulerReleve,
  apercuReleve,
  bornesPeriode,
  deciderReleve,
  detailFacture,
  detailReleve,
  envoyerReleve,
  etablirReleve,
  listerFactures,
  listerReleves,
  marquerPayee,
  type ConditionsConvention,
  type ModeLicence,
} from './facturation.ts';
import { ErreurRegistre } from './registre.ts';

initializeApp();

// Même région que Firestore : les données financières restent en Afrique.
setGlobalOptions({ region: 'africa-south1', maxInstances: 10 });

let pool: Pool | null = null;
function registre(): Pool {
  if (!pool) {
    const url = process.env.REGISTRE_URL;
    if (!url) throw new HttpsError('unavailable', 'Registre financier non configuré.');
    pool = creerPool(url);
  }
  return pool;
}

// ---------------------------------------------------------------- Validation des entrées

const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const texte = (v: unknown, max = 120): string | null => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);
const jour = (v: unknown): string | null => (typeof v === 'string' && JOUR.test(v) ? v : null);
const parmi = <T extends string>(v: unknown, liste: readonly T[]): T | null => (liste.includes(v as T) ? (v as T) : null);

const STATUTS = ['INITIEE', 'EN_ATTENTE_OPERATEUR', 'REUSSIE', 'ECHOUEE', 'ANNULEE'] as const;

/** Enveloppe commune : erreurs métier traduites, erreurs internes jamais détaillées au client. */
function appel<T>(fn: (req: CallableRequest<Record<string, unknown>>) => Promise<T>) {
  return onCall<Record<string, unknown>>(async (req) => {
    try {
      return await fn(req);
    } catch (e) {
      if (e instanceof HttpsError) throw e;
      if (e instanceof AccesRefuse) throw new HttpsError('permission-denied', e.message);
      // Règle métier refusée (écart non justifié, journée clôturée…) : le message est fait pour l'utilisateur.
      if (e instanceof ErreurRegistre) throw new HttpsError('failed-precondition', e.message);
      console.error(e);
      throw new HttpsError('internal', 'Erreur du registre financier. Réessayez plus tard.');
    }
  });
}

// ---------------------------------------------------------------- Fonctions

/** Comptes d'un EMF et totaux (encours des clients, trésorerie, produits) [EMF-02, EMF-10]. */
export const registreComptes = appel(async (req) => {
  const p = perimetreRegistre(lireJeton(req.auth), texte(req.data?.emfId, 64));
  if (!p.emfId) throw new HttpsError('invalid-argument', 'Précisez l’EMF.');
  return comptesEmf(registre(), p.emfId);
});

/** Journal des opérations, filtré et paginé [ADM-04, CPT-01]. */
export const registreOperations = appel(async (req) => {
  const d = req.data ?? {};
  const p = perimetreRegistre(lireJeton(req.auth), texte(d.emfId, 64));
  const f: FiltresOperations = {
    statut: parmi(d.statut, STATUTS),
    type: texte(d.type, 40),
    du: jour(d.du),
    au: jour(d.au),
    recherche: texte(d.recherche, 80),
    titulaireId: texte(d.titulaireId, 128),
    limite: typeof d.limite === 'number' ? d.limite : 50,
    apres: texte(d.apres, 36),
  };
  return operations(registre(), p, f);
});

/** Détail d'une opération : mouvements, écritures, confirmations de l'opérateur, opérations liées. */
export const registreOperation = appel(async (req) => {
  const p = perimetreRegistre(lireJeton(req.auth), null);
  const id = texte(req.data?.id, 36);
  if (!id) throw new HttpsError('invalid-argument', 'Identifiant manquant.');
  const d = await detailOperation(registre(), p, id);
  if (!d) throw new HttpsError('not-found', 'Opération introuvable.');
  return d;
});

/** Supervision : volumes, échecs, attentes anormales, confirmations suspectes, intégrité [ADM-04]. */
export const registreSupervision = appel(async (req) => {
  const j = lireJeton(req.auth);
  if (!peutSuperviser(j)) throw new HttpsError('permission-denied', 'Réservé à l’administration NTÊMO et aux auditeurs.');
  const p = perimetreRegistre(j, texte(req.data?.emfId, 64));
  const du = jour(req.data?.du);
  const au = jour(req.data?.au);
  if (!du || !au || du > au) throw new HttpsError('invalid-argument', 'Période invalide.');
  if ((Date.parse(au) - Date.parse(du)) / 86_400_000 > 366) throw new HttpsError('invalid-argument', 'Période limitée à un an.');
  return supervision(registre(), p, du, au);
});

// ---------------------------------------------------------------- Rapprochement et trésorerie [EMF-04, EMF-10, RG-04]

/** Nom de la personne (fiche du personnel), pour l'historique des justifications et des clôtures. */
async function personne(j: Jeton): Promise<Personne> {
  const fiche = (await getFirestore().doc(`personnel/${j.uid}`).get()).data();
  return { uid: j.uid, nom: fiche ? `${fiche.prenoms ?? ''} ${fiche.nom ?? ''}`.trim() : j.uid };
}

/**
 * Journal d'audit (Firestore), écrit par le serveur après chaque action de rapprochement.
 * Échec d'écriture du journal : signalé dans les journaux techniques, sans annuler l'action déjà validée en base.
 */
async function journaliser(j: Jeton, emfId: string, action: string, objetId: string, apres: unknown, objetType = 'RAPPROCHEMENT') {
  try {
    await getFirestore().collection('journal_audit').add({
      horodatage: FieldValue.serverTimestamp(),
      acteur_type: 'PERSONNEL',
      acteur_id: j.uid,
      action,
      objet_type: objetType,
      objet_id: objetId,
      valeur_avant: null,
      valeur_apres: apres,
      emf_id: emfId,
    });
  } catch (e) {
    console.error('Journal d’audit non écrit', action, objetId, e);
  }
}

/** Lecture : le gestionnaire pour son EMF ; NTÊMO et l'auditeur pour l'EMF demandé. */
function emfLisible(req: CallableRequest<Record<string, unknown>>): string {
  const p = perimetreRegistre(lireJeton(req.auth), texte(req.data?.emfId, 64));
  if (!p.emfId) throw new HttpsError('invalid-argument', 'Précisez l’EMF.');
  return p.emfId;
}

export const rapprochementJournees = appel(async (req) => {
  const emfId = emfLisible(req);
  const du = jour(req.data?.du);
  const au = jour(req.data?.au);
  if (!du || !au || du > au || (Date.parse(au) - Date.parse(du)) / 86_400_000 > 92) throw new HttpsError('invalid-argument', 'Période invalide (3 mois au plus).');
  return listeJournees(registre(), emfId, du, au);
});

export const rapprochementJournee = appel(async (req) => {
  const emfId = emfLisible(req);
  const j = jour(req.data?.journee);
  if (!j) throw new HttpsError('invalid-argument', 'Journée invalide.');
  return etatJournee(registre(), emfId, j);
});

export const rapprochementImporter = appel(async (req) => {
  const jeton = lireJeton(req.auth);
  const emfId = emfDuGestionnaire(jeton);
  const j = jour(req.data?.journee);
  const operateur = parmi(req.data?.operateur, ['MTN', 'AIRTEL'] as const);
  const brutes = req.data?.lignes;
  if (!j || !operateur || !Array.isArray(brutes)) throw new HttpsError('invalid-argument', 'Demande invalide.');
  const lignes: LigneReleve[] = brutes.map((l: Record<string, unknown>) => ({
    ref_operateur: String(l?.ref_operateur ?? '').trim(),
    sens: l?.sens === 'SORTIE' ? 'SORTIE' : l?.sens === 'ENTREE' ? 'ENTREE' : ('?' as never),
    montant: Number(l?.montant),
    horodatage: String(l?.horodatage ?? ''),
  }));
  const r = await importerReleve(registre(), emfId, j, operateur, lignes, await personne(jeton));
  await journaliser(jeton, emfId, 'RELEVE_IMPORTE', `${emfId}:${j}`, { operateur, ...r });
  return r;
});

export const rapprochementJustifier = appel(async (req) => {
  const jeton = lireJeton(req.auth);
  const emfId = emfDuGestionnaire(jeton);
  const id = Number(req.data?.ecartId);
  const justification = typeof req.data?.justification === 'string' ? req.data.justification : '';
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpsError('invalid-argument', 'Écart invalide.');
  const r = await justifierEcart(registre(), emfId, id, justification, await personne(jeton));
  await journaliser(jeton, emfId, 'ECART_JUSTIFIE', `${emfId}:${r.journee}`, { ecart: id, justification: justification.trim() });
  return r;
});

export const rapprochementCloturer = appel(async (req) => {
  const jeton = lireJeton(req.auth);
  const emfId = emfDuGestionnaire(jeton);
  const j = jour(req.data?.journee);
  const s = (req.data?.soldes ?? {}) as Record<string, unknown>;
  const montant = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) ? v : null);
  const mtn = montant(s.mtn);
  const airtel = montant(s.airtel);
  if (!j || mtn === null || airtel === null) throw new HttpsError('invalid-argument', 'Soldes constatés MTN et Airtel obligatoires.');
  const r = await cloturerJournee(registre(), emfId, j, { mtn, airtel, banque: montant(s.banque) }, await personne(jeton));
  await journaliser(jeton, emfId, 'JOURNEE_CLOTUREE', `${emfId}:${j}`, { soldes: { mtn, airtel, banque: montant(s.banque) }, ...r });
  return r;
});

export const tresorerieEmf = appel(async (req) => tresorerie(registre(), emfLisible(req)));

// ---------------------------------------------------------------- Facturation [FAC-03..06, EMF-13]

const aujourdhuiBrazzaville = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Brazzaville' }).format(new Date());
const PERIODE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Convention SIGNÉE en vigueur le dernier jour du mois (Firestore : emf/{code}/conventions). */
async function conventionDuMois(emfId: string, periode: string): Promise<ConditionsConvention | null> {
  const fin = new Date(`${bornesPeriode(periode).fin}T12:00:00Z`);
  fin.setUTCDate(fin.getUTCDate() - 1);
  const dernierJour = fin.toISOString().slice(0, 10);
  const snap = await getFirestore().collection(`emf/${emfId}/conventions`).where('statut', '==', 'SIGNEE').get();
  const c = snap.docs
    .map((d) => d.data())
    .filter((x) => x.date_debut <= dernierJour && (!x.date_fin || x.date_fin >= dernierJour))
    .sort((x, y) => String(y.date_debut).localeCompare(String(x.date_debut)))[0];
  if (!c) return null;
  return {
    reference: String(c.reference),
    part_ntemo_pct: Number(c.part_ntemo_commission_pct),
    licence_mode: c.licence_mode as ModeLicence,
    licence_forfait_mensuel: Number(c.licence_forfait_mensuel ?? 0),
    licence_prix_par_client: Number(c.licence_prix_par_client ?? 0),
  };
}

function periodeValide(v: unknown): string {
  if (typeof v !== 'string' || !PERIODE.test(v)) throw new HttpsError('invalid-argument', 'Période invalide (AAAA-MM).');
  return v;
}
function exigerAdmin(j: Jeton) {
  if (!estAdminNtemo(j)) throw new HttpsError('permission-denied', 'Réservé à l’administration NTÊMO.');
}

/** Pour chaque EMF : convention du mois, aperçu calculé et relevé existant. */
export const facturationApercu = appel(async (req) => {
  const j = lireJeton(req.auth);
  exigerAdmin(j);
  const periode = periodeValide(req.data?.periode);
  const emfs = (await getFirestore().collection('emf').get()).docs.map((d) => d.data());
  const releves = await listerReleves(registre(), { emfId: null, periode });
  return Promise.all(
    emfs
      .filter((e) => e.statut !== 'EN_ONBOARDING')
      .map(async (e) => {
        const convention = await conventionDuMois(e.code, periode);
        return {
          emf: { code: e.code, sigle: e.sigle, raison_sociale: e.raison_sociale },
          convention,
          apercu: convention ? await apercuReleve(registre(), e.code, periode, convention) : null,
          releves: releves.filter((r) => r.emf_id === e.code),
        };
      }),
  );
});

export const facturationEtablir = appel(async (req) => {
  const j = lireJeton(req.auth);
  exigerAdmin(j);
  const periode = periodeValide(req.data?.periode);
  const emfId = texte(req.data?.emfId, 64);
  if (!emfId) throw new HttpsError('invalid-argument', 'Précisez l’EMF.');
  const convention = await conventionDuMois(emfId, periode);
  if (!convention) throw new HttpsError('failed-precondition', 'Aucune convention signée en vigueur pour ce mois : relevé impossible.');
  const r = await etablirReleve(registre(), emfId, periode, aujourdhuiBrazzaville(), convention, await personne(j));
  await journaliser(j, emfId, 'RELEVE_COMMISSIONS_ETABLI', r.id, { periode, montant_ht: r.montant_ht, convention: convention.reference }, 'FACTURATION');
  return r;
});

export const facturationEnvoyer = appel(async (req) => {
  const j = lireJeton(req.auth);
  exigerAdmin(j);
  const id = texte(req.data?.releveId, 36);
  if (!id) throw new HttpsError('invalid-argument', 'Relevé invalide.');
  const r = await envoyerReleve(registre(), id);
  await journaliser(j, r.emf_id, 'RELEVE_COMMISSIONS_ENVOYE', id, { periode: r.periode, montant_ht: r.montant_ht }, 'FACTURATION');
  return { statut: 'ENVOYE' };
});

export const facturationAnnulerReleve = appel(async (req) => {
  const j = lireJeton(req.auth);
  exigerAdmin(j);
  const id = texte(req.data?.releveId, 36);
  const motif = typeof req.data?.motif === 'string' ? req.data.motif : '';
  if (!id) throw new HttpsError('invalid-argument', 'Relevé invalide.');
  const r = await annulerReleve(registre(), id, motif);
  await journaliser(j, r.emf_id, 'RELEVE_COMMISSIONS_ANNULE', id, { periode: r.periode, motif: motif.trim() }, 'FACTURATION');
  return { statut: 'ANNULE' };
});

/** Décision de l'EMF : valider (la facture est émise) ou contester avec un motif. */
export const facturationDecider = appel(async (req) => {
  const j = lireJeton(req.auth);
  const emfId = emfDuGestionnaire(j);
  const id = texte(req.data?.releveId, 36);
  if (!id) throw new HttpsError('invalid-argument', 'Relevé invalide.');
  const valider = req.data?.valider === true;
  const motif = typeof req.data?.motif === 'string' ? req.data.motif : '';
  const db = getFirestore();
  const [societe, fiscalite, emf] = await Promise.all([
    db.doc('parametres_plateforme/societe').get(),
    db.doc('parametres_plateforme/fiscalite').get(),
    db.doc(`emf/${emfId}`).get(),
  ]);
  if (valider && !societe.exists) throw new HttpsError('failed-precondition', 'L’identité de NTÊMO pour les factures n’est pas encore renseignée : prévenez l’administration NTÊMO.');
  const s = societe.data() ?? {};
  const e = emf.data() ?? {};
  const champ = (o: Record<string, unknown>, k: string) => (typeof o[k] === 'string' ? (o[k] as string) : null);
  const ctx = {
    emetteur: {
      ...Object.fromEntries(['raison_sociale', 'forme_juridique', 'adresse', 'ville', 'rccm', 'niu', 'telephone', 'email', 'coordonnees_bancaires'].map((k) => [k, champ(s, k)])),
      delai_paiement_jours: typeof s.delai_paiement_jours === 'number' ? s.delai_paiement_jours : 30,
    },
    destinataire: Object.fromEntries(['code', 'raison_sociale', 'sigle', 'numero_agrement_cobac', 'adresse', 'ville'].map((k) => [k, champ(e, k)])),
    taux_tva: typeof fiscalite.data()?.taux_tva === 'number' ? (fiscalite.data()!.taux_tva as number) : 0.189,
    aujourdhui: aujourdhuiBrazzaville(),
  };
  const r = await deciderReleve(registre(), id, emfId, valider ? { valider: true } : { valider: false, motif }, await personne(j), ctx);
  await journaliser(j, emfId, valider ? 'RELEVE_COMMISSIONS_VALIDE' : 'RELEVE_COMMISSIONS_CONTESTE', id, valider ? r.facture : { motif: motif.trim() }, 'FACTURATION');
  if (r.facture) await journaliser(j, emfId, 'FACTURE_EMISE', r.facture.id, r.facture, 'FACTURATION');
  return r;
});

export const facturationReleves = appel(async (req) => {
  const p = perimetreFacturation(lireJeton(req.auth), texte(req.data?.emfId, 64));
  return listerReleves(registre(), { emfId: p.emfId, periode: texte(req.data?.periode, 7), masquerBrouillons: p.masquerBrouillons });
});

export const facturationReleve = appel(async (req) => {
  const p = perimetreFacturation(lireJeton(req.auth), null);
  const d = await detailReleve(registre(), texte(req.data?.id, 36) ?? '', p.emfId, p.masquerBrouillons);
  if (!d) throw new HttpsError('not-found', 'Relevé introuvable.');
  return d;
});

export const facturationFactures = appel(async (req) => {
  const p = perimetreFacturation(lireJeton(req.auth), texte(req.data?.emfId, 64));
  return listerFactures(registre(), p.emfId);
});

export const facturationFacture = appel(async (req) => {
  const p = perimetreFacturation(lireJeton(req.auth), null);
  const d = await detailFacture(registre(), texte(req.data?.id, 36) ?? '', p.emfId);
  if (!d) throw new HttpsError('not-found', 'Facture introuvable.');
  return d;
});

export const facturationPayer = appel(async (req) => {
  const j = lireJeton(req.auth);
  exigerAdmin(j);
  const id = texte(req.data?.id, 36);
  const payeeLe = jour(req.data?.payeeLe);
  const reference = texte(req.data?.reference, 80);
  if (!id || !payeeLe || !reference) throw new HttpsError('invalid-argument', 'Date et référence du paiement obligatoires.');
  if (payeeLe > aujourdhuiBrazzaville()) throw new HttpsError('invalid-argument', 'La date de paiement ne peut pas être dans le futur.');
  await marquerPayee(registre(), id, payeeLe, reference, await personne(j));
  const f = await detailFacture(registre(), id, null);
  await journaliser(j, f?.facture.emf_id ?? '', 'FACTURE_PAYEE', id, { numero: f?.facture.numero, payee_le: payeeLe, reference }, 'FACTURATION');
  return { statut: 'PAYEE' };
});

export const facturationAnnulerFacture = appel(async (req) => {
  const j = lireJeton(req.auth);
  exigerAdmin(j);
  const id = texte(req.data?.id, 36);
  const motif = typeof req.data?.motif === 'string' ? req.data.motif : '';
  if (!id) throw new HttpsError('invalid-argument', 'Facture invalide.');
  await annulerFacture(registre(), id, motif, await personne(j));
  const f = await detailFacture(registre(), id, null);
  await journaliser(j, f?.facture.emf_id ?? '', 'FACTURE_ANNULEE', id, { numero: f?.facture.numero, motif: motif.trim() }, 'FACTURATION');
  return { statut: 'ANNULEE' };
});
