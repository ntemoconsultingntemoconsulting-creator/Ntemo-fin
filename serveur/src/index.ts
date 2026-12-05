/**
 * Cloud Functions de NTÊMO Fin : la seule porte d'accès au registre financier depuis le web.
 * Chaque appel : jeton vérifié par Firebase → périmètre déterminé par le rôle (acces.ts) →
 * lecture limitée à ce périmètre. Le navigateur ne parle jamais à PostgreSQL.
 *
 * Connexion au registre : REGISTRE_URL en local, instance Cloud SQL (REGISTRE_INSTANCE + secret REGISTRE_MDP) en ligne.
 * - Émulateur : serveur/.env.local (écrit par outils/pg-dev.ts).
 * - En ligne : secret Secret Manager (Cloud SQL), à brancher avec le passage au forfait Blaze.
 */
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { randomUUID } from 'node:crypto';
import { getStorage } from 'firebase-admin/storage';
import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall, onRequest, type CallableOptions, type CallableRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { setGlobalOptions } from 'firebase-functions/v2/options';
import { onMessagePublished } from 'firebase-functions/v2/pubsub';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import {
  AccesRefuse,
  emfDuGestionnaire,
  emfDuGuichet,
  emfPourAnalyseLbc,
  estAdminNtemo,
  exigerSuperAdmin,
  lireJeton,
  perimetreFacturation,
  perimetreRegistre,
  peutSuperviser,
  type Jeton,
} from './acces.ts';
import { ErreurClient, telephoneLisible, validerDossierKyc, validerInscription } from './clients.ts';
import { executerValidationApprouvee, ouvrirCompteEpargneClient, type DemandeValidationEntree } from './automatisations.ts';
import { creerPool, creerPoolCloudSql, type Pool } from './base.ts';
import { analyserLbcEmf, criblerClients } from './lbc.ts';
import { comptesEmf, detailOperation, indicateursFinanciers, operations, supervision, type FiltresOperations } from './lectures.ts';
import {
  cloturerJournee,
  etatJournee,
  importerReleve,
  justifierEcart,
  listeJournees,
  syntheseRapprochements,
  tresorerie,
  type LigneReleve,
  type Personne,
} from './rapprochement.ts';
import { scellerEntree, scellerManquantes, verifierJournal } from './journal.ts';
import { executerParEmf } from './taches.ts';
import {
  annulerFacture,
  detailAvoir,
  emettreAvoir,
  listerAvoirs,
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
  reglerAvoir,
  type ConditionsConvention,
  type ModeLicence,
} from './facturation.ts';
import {
  ErreurPersonnel,
  validerAffectation,
  validerCreationPersonnel,
  validerModificationPersonnel,
  verifierDesactivationPersonnel,
} from './personnel.ts';
import { calculerFrais, type LigneFrais } from './frais.ts';
import {
  demanderDepotMobileMoney,
  demanderRetraitMobileMoney,
  deposerEspecesGuichet,
  ErreurRegistre,
  historiqueClient,
  lireCompte,
  traiterConfirmation,
  type Compte,
  type PlafondsDepot,
} from './registre.ts';
import {
  exigeDoubleValidation,
  libelleOperation,
  modeMobileMoney,
  operateurDuNumero,
  statutClient,
  validerDemandeArgent,
  type Sens as SensArgent,
} from './argentClient.ts';
import { signatureDepuisEntetes, traiterWebhookOperateur } from './webhooks.ts';
import {
  alimenterCoffreClient,
  annulerDeblocage,
  cloturerCoffre,
  coffresDuClient,
  creerCoffre,
  executerDeblocagesEchus,
  retirerDuCoffre,
  type CoffreAvecDemande,
} from './coffres.ts';
import {
  coffreLibre,
  dateBrazzaville,
  ErreurCoffre,
  exigerMontant,
  exigerReference,
  limiteCoffres,
  parametresDeblocage,
  validerNouveauCoffre,
} from './coffreClient.ts';

initializeApp();

// Même région que Firestore : les données financières restent en Afrique.

// En ligne : instance Cloud SQL (serveur/.env.<projet>) et mot de passe dans Secret Manager.
// En local : REGISTRE_URL, écrite par outils/pg-dev.ts dans serveur/.env.local.
const REGISTRE_MDP = defineSecret('REGISTRE_MDP');
setGlobalOptions({ region: 'africa-south1', maxInstances: 10, secrets: [REGISTRE_MDP] });

/** Registre joignable dans cet environnement (sinon, les traitements qui en dépendent sont sautés). */
const registreConfigure = () => Boolean(process.env.REGISTRE_URL || process.env.REGISTRE_INSTANCE);

let pool: Promise<Pool> | null = null;
function registre(): Promise<Pool> {
  if (!pool) {
    pool = ouvrirRegistre().catch((e) => {
      pool = null; // nouvel essai au prochain appel
      throw e;
    });
  }
  return pool;
}
async function ouvrirRegistre(): Promise<Pool> {
  const url = process.env.REGISTRE_URL;
  if (url) return creerPool(url);
  const instance = process.env.REGISTRE_INSTANCE;
  const motDePasse = REGISTRE_MDP.value();
  if (!instance || !motDePasse) throw new HttpsError('unavailable', 'Registre financier non configuré.');
  return creerPoolCloudSql(instance, process.env.REGISTRE_UTILISATEUR ?? 'postgres', motDePasse, process.env.REGISTRE_BASE ?? 'ntemo');
}

// ---------------------------------------------------------------- Validation des entrées

const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const texte = (v: unknown, max = 120): string | null => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);
const jour = (v: unknown): string | null => (typeof v === 'string' && JOUR.test(v) ? v : null);
const parmi = <T extends string>(v: unknown, liste: readonly T[]): T | null => (liste.includes(v as T) ? (v as T) : null);

const STATUTS = ['INITIEE', 'EN_ATTENTE_OPERATEUR', 'REUSSIE', 'ECHOUEE', 'ANNULEE'] as const;

/** Enveloppe commune : erreurs métier traduites, erreurs internes jamais détaillées au client. */
function appel<T>(fn: (req: CallableRequest<Record<string, unknown>>) => Promise<T>, options: CallableOptions = {}) {
  return onCall<Record<string, unknown>>(options, async (req) => {
    try {
      return await fn(req);
    } catch (e) {
      if (e instanceof HttpsError) throw e;
      if (e instanceof AccesRefuse) throw new HttpsError('permission-denied', e.message);
      if (e instanceof ErreurPersonnel) throw new HttpsError('invalid-argument', e.message);
      if (e instanceof ErreurClient) throw new HttpsError('invalid-argument', e.message);
      if (e instanceof ErreurCoffre) throw new HttpsError('invalid-argument', e.message);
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
  return comptesEmf(await registre(), p.emfId);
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
  return operations(await registre(), p, f);
});

/** Détail d'une opération : mouvements, écritures, confirmations de l'opérateur, opérations liées. */
export const registreOperation = appel(async (req) => {
  const p = perimetreRegistre(lireJeton(req.auth), null);
  const id = texte(req.data?.id, 36);
  if (!id) throw new HttpsError('invalid-argument', 'Identifiant manquant.');
  const d = await detailOperation(await registre(), p, id);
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
  return supervision(await registre(), p, du, au);
});

/** Indicateurs financiers du pilote sur 1 à 12 mois (6 par défaut), au jour près si `du` et `au` sont donnés : volumes, clients actifs, revenus facturés, encours [ADM-05]. */
export const registreIndicateurs = appel(async (req) => {
  const j = lireJeton(req.auth);
  if (!peutSuperviser(j)) throw new HttpsError('permission-denied', 'Réservé à l’administration NTÊMO et aux auditeurs.');
  const p = perimetreRegistre(j, texte(req.data?.emfId, 64));
  const mois = typeof req.data?.mois === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(req.data.mois) ? req.data.mois : null;
  if (!mois) throw new HttpsError('invalid-argument', 'Mois invalide (AAAA-MM).');
  const nbMois = Number(req.data?.nbMois ?? 6);
  if (!Number.isInteger(nbMois) || nbMois < 1 || nbMois > 12) throw new HttpsError('invalid-argument', 'Période invalide (1 à 12 mois).');
  const du = jour(req.data?.du);
  const au = jour(req.data?.au);
  if (du && au && du > au) throw new HttpsError('invalid-argument', 'Période invalide.');
  return indicateursFinanciers(await registre(), p.emfId, mois, nbMois, du, au);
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
async function journaliser(
  j: Jeton,
  emfId: string | null,
  action: string,
  objetId: string,
  apres: unknown,
  objetType = 'RAPPROCHEMENT',
  avant: unknown = null,
) {
  try {
    await getFirestore().collection('journal_audit').add({
      horodatage: FieldValue.serverTimestamp(),
      acteur_type: 'PERSONNEL',
      acteur_id: j.uid,
      action,
      objet_type: objetType,
      objet_id: objetId,
      valeur_avant: avant,
      valeur_apres: apres,
      ...(emfId ? { emf_id: emfId } : {}),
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
  return listeJournees(await registre(), emfId, du, au);
});

export const rapprochementJournee = appel(async (req) => {
  const emfId = emfLisible(req);
  const j = jour(req.data?.journee);
  if (!j) throw new HttpsError('invalid-argument', 'Journée invalide.');
  return etatJournee(await registre(), emfId, j);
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
  const r = await importerReleve(await registre(), emfId, j, operateur, lignes, await personne(jeton));
  await journaliser(jeton, emfId, 'RELEVE_IMPORTE', `${emfId}:${j}`, { operateur, ...r });
  return r;
});

export const rapprochementJustifier = appel(async (req) => {
  const jeton = lireJeton(req.auth);
  const emfId = emfDuGestionnaire(jeton);
  const id = Number(req.data?.ecartId);
  const justification = typeof req.data?.justification === 'string' ? req.data.justification : '';
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpsError('invalid-argument', 'Écart invalide.');
  const r = await justifierEcart(await registre(), emfId, id, justification, await personne(jeton));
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
  const r = await cloturerJournee(await registre(), emfId, j, { mtn, airtel, banque: montant(s.banque) }, await personne(jeton));
  await journaliser(jeton, emfId, 'JOURNEE_CLOTUREE', `${emfId}:${j}`, { soldes: { mtn, airtel, banque: montant(s.banque) }, ...r });
  return r;
});

export const tresorerieEmf = appel(async (req) => tresorerie(await registre(), emfLisible(req)));

/** Synthèse des rapprochements de tous les EMF sur une période (NTÊMO et auditeur). */
export const rapprochementSynthese = appel(async (req) => {
  const j = lireJeton(req.auth);
  if (!peutSuperviser(j)) throw new AccesRefuse('Vue transversale réservée à l’administration NTÊMO et aux auditeurs.');
  const du = jour(req.data?.du);
  const au = jour(req.data?.au);
  if (!du || !au || du > au) throw new HttpsError('invalid-argument', 'Période invalide.');
  return syntheseRapprochements(await registre(), du, au);
});

const RAPPORTS_AUDITES = ['journal', 'alertes', 'declarations', 'reclamations'] as const;

/** Journalise un export CSV réalisé par l'auditeur (l'auditeur est en lecture seule dans Firestore). */
export const auditJournaliserExport = appel(async (req) => {
  const j = lireJeton(req.auth);
  if (!j.roles.includes('AUDITEUR') && !j.roles.includes('SUPER_ADMIN')) {
    throw new AccesRefuse('Seul un auditeur peut journaliser un export de rapport.');
  }
  const rapport = parmi(req.data?.rapport, RAPPORTS_AUDITES);
  const du = jour(req.data?.du);
  const au = jour(req.data?.au);
  const nbLignes = typeof req.data?.nbLignes === 'number' && Number.isInteger(req.data.nbLignes) && req.data.nbLignes >= 0 ? req.data.nbLignes : null;
  if (!rapport || !du || !au || du > au || nbLignes === null) {
    throw new HttpsError('invalid-argument', 'Paramètres d’export invalides.');
  }
  await journaliser(j, null, 'RAPPORT_EXPORTE', rapport, { rapport, du, au, nb_lignes: nbLignes }, 'RAPPORT');
  return { ok: true };
});

// ---------------------------------------------------------------- Scellement du journal d'audit [ADM-06, SFD-10]

/** Scelle chaque nouvelle entrée, quel que soit son auteur (navigateur, serveur, outil). Rejoué en cas d'échec. */
export const onJournalAjoute = onDocumentCreated({ document: 'journal_audit/{entreeId}', retry: true }, async (event) => {
  // Contenu reçu avec l'événement, et non relu : une entrée altérée entre-temps sera détectée.
  if (event.data) await scellerEntree(getFirestore(), event.params.entreeId, event.data.data());
});

/** Contrôle toute la chaîne. Mêmes lecteurs que le journal. */
export const journalVerifier = appel(
  async (req) => {
    const j = lireJeton(req.auth);
    if (!j.roles.includes('AUDITEUR') && !j.roles.includes('SUPER_ADMIN')) throw new AccesRefuse('Contrôle réservé au super administrateur et aux auditeurs.');
    const reference = texte(req.data?.reference, 64);
    if (req.data?.reference && !/^[0-9a-f]{64}$/.test(reference ?? '')) throw new HttpsError('invalid-argument', 'Empreinte invalide : 64 caractères attendus.');
    return verifierJournal(getFirestore(), reference);
  },
  { timeoutSeconds: 300, memory: '512MiB' },
);

/** Scelle les entrées antérieures au scellement, ou manquées. L'opération est elle-même journalisée. */
export const journalScellerManquantes = appel(
  async (req) => {
    const j = lireJeton(req.auth);
    exigerSuperAdmin(j);
    const nombre = await scellerManquantes(getFirestore());
    if (nombre > 0) await journaliser(j, null, 'JOURNAL_SCELLE', 'journal', { nombre }, 'JOURNAL');
    return { nombre };
  },
  { timeoutSeconds: 300, memory: '512MiB' },
);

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
  const releves = await listerReleves(await registre(), { emfId: null, periode });
  return Promise.all(
    emfs
      .filter((e) => e.statut !== 'EN_ONBOARDING')
      .map(async (e) => {
        const convention = await conventionDuMois(e.code, periode);
        return {
          emf: { code: e.code, sigle: e.sigle, raison_sociale: e.raison_sociale },
          convention,
          apercu: convention ? await apercuReleve(await registre(), e.code, periode, convention) : null,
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
  const r = await etablirReleve(await registre(), emfId, periode, aujourdhuiBrazzaville(), convention, await personne(j));
  await journaliser(j, emfId, 'RELEVE_COMMISSIONS_ETABLI', r.id, { periode, montant_ht: r.montant_ht, convention: convention.reference }, 'FACTURATION');
  return r;
});

export const facturationEnvoyer = appel(async (req) => {
  const j = lireJeton(req.auth);
  exigerAdmin(j);
  const id = texte(req.data?.releveId, 36);
  if (!id) throw new HttpsError('invalid-argument', 'Relevé invalide.');
  const r = await envoyerReleve(await registre(), id);
  await journaliser(j, r.emf_id, 'RELEVE_COMMISSIONS_ENVOYE', id, { periode: r.periode, montant_ht: r.montant_ht }, 'FACTURATION');
  return { statut: 'ENVOYE' };
});

export const facturationAnnulerReleve = appel(async (req) => {
  const j = lireJeton(req.auth);
  exigerAdmin(j);
  const id = texte(req.data?.releveId, 36);
  const motif = typeof req.data?.motif === 'string' ? req.data.motif : '';
  if (!id) throw new HttpsError('invalid-argument', 'Relevé invalide.');
  const r = await annulerReleve(await registre(), id, motif);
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
  const r = await deciderReleve(await registre(), id, emfId, valider ? { valider: true } : { valider: false, motif }, await personne(j), ctx);
  await journaliser(j, emfId, valider ? 'RELEVE_COMMISSIONS_VALIDE' : 'RELEVE_COMMISSIONS_CONTESTE', id, valider ? r.facture : { motif: motif.trim() }, 'FACTURATION');
  if (r.facture) await journaliser(j, emfId, 'FACTURE_EMISE', r.facture.id, r.facture, 'FACTURATION');
  return r;
});

export const facturationReleves = appel(async (req) => {
  const p = perimetreFacturation(lireJeton(req.auth), texte(req.data?.emfId, 64));
  return listerReleves(await registre(), { emfId: p.emfId, periode: texte(req.data?.periode, 7), masquerBrouillons: p.masquerBrouillons });
});

export const facturationReleve = appel(async (req) => {
  const p = perimetreFacturation(lireJeton(req.auth), null);
  const d = await detailReleve(await registre(), texte(req.data?.id, 36) ?? '', p.emfId, p.masquerBrouillons);
  if (!d) throw new HttpsError('not-found', 'Relevé introuvable.');
  return d;
});

export const facturationFactures = appel(async (req) => {
  const p = perimetreFacturation(lireJeton(req.auth), texte(req.data?.emfId, 64));
  return listerFactures(await registre(), p.emfId);
});

export const facturationFacture = appel(async (req) => {
  const p = perimetreFacturation(lireJeton(req.auth), null);
  const d = await detailFacture(await registre(), texte(req.data?.id, 36) ?? '', p.emfId);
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
  await marquerPayee(await registre(), id, payeeLe, reference, await personne(j));
  const f = await detailFacture(await registre(), id, null);
  await journaliser(j, f?.facture.emf_id ?? '', 'FACTURE_PAYEE', id, { numero: f?.facture.numero, payee_le: payeeLe, reference }, 'FACTURATION');
  return { statut: 'PAYEE' };
});

export const facturationAnnulerFacture = appel(async (req) => {
  const j = lireJeton(req.auth);
  exigerAdmin(j);
  const id = texte(req.data?.id, 36);
  const motif = typeof req.data?.motif === 'string' ? req.data.motif : '';
  if (!id) throw new HttpsError('invalid-argument', 'Facture invalide.');
  const avoir = await annulerFacture(await registre(), id, motif, await personne(j), aujourdhuiBrazzaville());
  const f = await detailFacture(await registre(), id, null);
  await journaliser(j, f?.facture.emf_id ?? '', 'FACTURE_ANNULEE', id, { numero: f?.facture.numero, motif: motif.trim(), avoir: avoir.numero }, 'FACTURATION');
  return { statut: 'ANNULEE', avoir };
});

/** Avoir sur une facture [FAC-05] : partiel (montant HT) ou total (montantHt absent). */
export const facturationAvoir = appel(async (req) => {
  const j = lireJeton(req.auth);
  exigerAdmin(j);
  const id = texte(req.data?.factureId, 36);
  const motif = typeof req.data?.motif === 'string' ? req.data.motif : '';
  const m = req.data?.montantHt;
  if (!id) throw new HttpsError('invalid-argument', 'Facture invalide.');
  if (m !== undefined && m !== null && typeof m !== 'number') throw new HttpsError('invalid-argument', 'Montant invalide.');
  const avoir = await emettreAvoir(await registre(), { factureId: id, montantHt: (m as number | null | undefined) ?? null, motif, aujourdhui: aujourdhuiBrazzaville(), par: await personne(j) });
  const f = await detailFacture(await registre(), id, null);
  await journaliser(j, f?.facture.emf_id ?? '', 'AVOIR_EMIS', avoir.id, { ...avoir, facture: f?.facture.numero, motif: motif.trim() }, 'FACTURATION');
  return avoir;
});

export const facturationAvoirs = appel(async (req) => {
  const p = perimetreFacturation(lireJeton(req.auth), texte(req.data?.emfId, 64));
  return listerAvoirs(await registre(), p.emfId);
});

export const facturationAvoirDetail = appel(async (req) => {
  const p = perimetreFacturation(lireJeton(req.auth), null);
  const a = await detailAvoir(await registre(), texte(req.data?.id, 36) ?? '', p.emfId);
  if (!a) throw new HttpsError('not-found', 'Avoir introuvable.');
  return a;
});

/** Règlement d'un avoir à rembourser : virement à l'EMF, ou déduction d'une autre facture à payer. */
export const facturationReglerAvoir = appel(async (req) => {
  const j = lireJeton(req.auth);
  exigerAdmin(j);
  const id = texte(req.data?.id, 36);
  const mode = parmi(req.data?.mode, ['REMBOURSEMENT', 'DEDUCTION'] as const);
  if (!id || !mode) throw new HttpsError('invalid-argument', 'Avoir ou mode de règlement invalide.');
  const reglement =
    mode === 'REMBOURSEMENT'
      ? { mode, regleLe: jour(req.data?.regleLe) ?? '', reference: texte(req.data?.reference, 80) ?? '' }
      : { mode, factureId: texte(req.data?.factureId, 36) ?? '' };
  const r = await reglerAvoir(await registre(), id, reglement, await personne(j), aujourdhuiBrazzaville());
  const a = await detailAvoir(await registre(), id, null);
  await journaliser(j, a?.emf_id ?? '', 'AVOIR_REGLE', id, { numero: a?.numero, montant_ttc: a?.montant_ttc, ...reglement, ...r }, 'FACTURATION');
  return r;
});

// ---------------------------------------------------------------- Personnel et rôles [ADM-02]

async function verifierEmfExistant(emfId: string | null): Promise<void> {
  if (!emfId) return;
  const snap = await getFirestore().doc(`emf/${emfId}`).get();
  if (!snap.exists) throw new HttpsError('not-found', `EMF « ${emfId} » introuvable.`);
  if (snap.data()?.statut === 'RESILIE') throw new HttpsError('failed-precondition', 'Impossible de rattacher un compte à un EMF résilié.');
}

async function lireFichePersonnel(uid: string): Promise<Record<string, unknown>> {
  const snap = await getFirestore().doc(`personnel/${uid}`).get();
  if (!snap.exists) throw new HttpsError('not-found', 'Membre du personnel introuvable.');
  return snap.data() as Record<string, unknown>;
}

/** Crée un compte personnel (Firebase Auth + claims + fiche Firestore), réservé au SUPER_ADMIN. */
export const personnelCreer = appel(async (req) => {
  const j = lireJeton(req.auth);
  exigerSuperAdmin(j);
  const v = validerCreationPersonnel(req.data ?? {});
  await verifierEmfExistant(v.emf_id);

  const auth = getAuth();
  const deja = await auth.getUserByEmail(v.email).catch((e: { code?: string }) => {
    if (e.code === 'auth/user-not-found') return null;
    throw e;
  });
  if (deja) throw new HttpsError('already-exists', 'Un compte existe déjà pour cette adresse e-mail.');

  const u = await auth.createUser({
    email: v.email,
    emailVerified: false,
    displayName: `${v.prenoms} ${v.nom}`,
  });
  await auth.setCustomUserClaims(u.uid, { roles: v.roles, emf_id: v.emf_id });

  await getFirestore().doc(`personnel/${u.uid}`).set({
    email: v.email,
    nom: v.nom,
    prenoms: v.prenoms,
    fonction: v.fonction,
    organisation: v.organisation,
    emf_id: v.emf_id,
    roles: v.roles,
    statut: 'INVITE',
    created_at: FieldValue.serverTimestamp(),
    updated_at: FieldValue.serverTimestamp(),
  });
  const lienMotDePasse = await auth.generatePasswordResetLink(v.email).catch(() => null);
  await journaliser(
    j,
    v.emf_id,
    'PERSONNEL_CREE',
    u.uid,
    { email: v.email, nom: v.nom, prenoms: v.prenoms, organisation: v.organisation, emf_id: v.emf_id, roles: v.roles },
    'PERSONNEL',
  );
  return { uid: u.uid, lienMotDePasse };
});

/** Modifie la fiche et les rôles d'un membre du personnel actif ou invité, et révoque ses jetons. */
export const personnelModifier = appel(async (req) => {
  const j = lireJeton(req.auth);
  exigerSuperAdmin(j);
  const uid = texte(req.data?.uid, 128);
  if (!uid) throw new HttpsError('invalid-argument', 'Compte invalide.');
  const avant = await lireFichePersonnel(uid);
  if (avant.statut === 'DESACTIVE') throw new HttpsError('failed-precondition', 'Réactivez ce compte avant de modifier ses rôles.');

  const v = validerModificationPersonnel(req.data ?? {}, { acteurUid: j.uid, cibleUid: uid });
  await verifierEmfExistant(v.emf_id);

  const auth = getAuth();
  await auth.updateUser(uid, { displayName: `${v.prenoms} ${v.nom}` });
  await auth.setCustomUserClaims(uid, { roles: v.roles, emf_id: v.emf_id });
  await auth.revokeRefreshTokens(uid);

  await getFirestore().doc(`personnel/${uid}`).update({
    nom: v.nom,
    prenoms: v.prenoms,
    fonction: v.fonction,
    organisation: v.organisation,
    emf_id: v.emf_id,
    roles: v.roles,
    updated_at: FieldValue.serverTimestamp(),
  });
  await journaliser(
    j,
    v.emf_id ?? (typeof avant.emf_id === 'string' ? avant.emf_id : null),
    'ROLES_MODIFIES',
    uid,
    { nom: v.nom, prenoms: v.prenoms, fonction: v.fonction, organisation: v.organisation, emf_id: v.emf_id, roles: v.roles },
    'PERSONNEL',
    {
      nom: avant.nom ?? null,
      prenoms: avant.prenoms ?? null,
      fonction: avant.fonction ?? null,
      organisation: avant.organisation ?? null,
      emf_id: avant.emf_id ?? null,
      roles: Array.isArray(avant.roles) ? avant.roles : [],
    },
  );
  return { ok: true };
});

/** Désactive un compte du personnel et révoque immédiatement ses sessions. */
export const personnelDesactiver = appel(async (req) => {
  const j = lireJeton(req.auth);
  exigerSuperAdmin(j);
  const uid = texte(req.data?.uid, 128);
  if (!uid) throw new HttpsError('invalid-argument', 'Compte invalide.');
  verifierDesactivationPersonnel(j.uid, uid);

  const avant = await lireFichePersonnel(uid);
  if (avant.statut === 'DESACTIVE') throw new HttpsError('failed-precondition', 'Ce compte est déjà désactivé.');

  const auth = getAuth();
  await auth.updateUser(uid, { disabled: true });
  await auth.setCustomUserClaims(uid, {});
  await auth.revokeRefreshTokens(uid);

  await getFirestore().doc(`personnel/${uid}`).update({
    statut: 'DESACTIVE',
    roles: [],
    updated_at: FieldValue.serverTimestamp(),
  });
  await journaliser(
    j,
    typeof avant.emf_id === 'string' ? avant.emf_id : null,
    'PERSONNEL_DESACTIVE',
    uid,
    { statut: 'DESACTIVE', roles: [] },
    'PERSONNEL',
    { statut: avant.statut ?? null, roles: Array.isArray(avant.roles) ? avant.roles : [] },
  );
  return { statut: 'DESACTIVE' };
});

/** Réactive un compte désactivé en lui attribuant ses rôles. */
export const personnelReactiver = appel(async (req) => {
  const j = lireJeton(req.auth);
  exigerSuperAdmin(j);
  const uid = texte(req.data?.uid, 128);
  if (!uid) throw new HttpsError('invalid-argument', 'Compte invalide.');
  const avant = await lireFichePersonnel(uid);
  if (avant.statut !== 'DESACTIVE') throw new HttpsError('failed-precondition', 'Ce compte n’est pas désactivé.');

  const v = validerAffectation(req.data?.roles, req.data?.emf_id, { acteurUid: j.uid, cibleUid: uid });
  await verifierEmfExistant(v.emf_id);

  const auth = getAuth();
  await auth.updateUser(uid, { disabled: false });
  await auth.setCustomUserClaims(uid, { roles: v.roles, emf_id: v.emf_id });
  await auth.revokeRefreshTokens(uid);

  await getFirestore().doc(`personnel/${uid}`).update({
    statut: 'ACTIF',
    organisation: v.organisation,
    emf_id: v.emf_id,
    roles: v.roles,
    updated_at: FieldValue.serverTimestamp(),
  });
  await journaliser(
    j,
    v.emf_id,
    'PERSONNEL_REACTIVE',
    uid,
    { statut: 'ACTIF', organisation: v.organisation, emf_id: v.emf_id, roles: v.roles },
    'PERSONNEL',
    { statut: 'DESACTIVE', roles: [] },
  );
  return { statut: 'ACTIF' };
});

/** Génère un lien de définition/réinitialisation de mot de passe pour un compte actif ou invité. */
export const personnelLienMotDePasse = appel(async (req) => {
  const j = lireJeton(req.auth);
  exigerSuperAdmin(j);
  const uid = texte(req.data?.uid, 128);
  if (!uid) throw new HttpsError('invalid-argument', 'Compte invalide.');
  const avant = await lireFichePersonnel(uid);
  if (avant.statut === 'DESACTIVE') throw new HttpsError('failed-precondition', 'Ce compte est désactivé.');
  const email = typeof avant.email === 'string' ? avant.email : null;
  if (!email) throw new HttpsError('failed-precondition', 'Adresse e-mail absente.');
  const lienMotDePasse = await getAuth().generatePasswordResetLink(email);
  return { lienMotDePasse };
});

/** Passe un compte « INVITE » à « ACTIF » lors de sa première connexion réussie. */
export const personnelConfirmerAcces = appel(async (req) => {
  const j = lireJeton(req.auth);
  if (j.roles.length === 0) throw new AccesRefuse('Aucun rôle attribué.');
  const ref = getFirestore().doc(`personnel/${j.uid}`);
  const snap = await ref.get();
  if (snap.exists && snap.data()?.statut === 'INVITE') {
    await ref.update({ statut: 'ACTIF', updated_at: FieldValue.serverTimestamp() });
    return { statut: 'ACTIF' };
  }
  return { statut: snap.data()?.statut ?? null };
});

// ---------------------------------------------------------------- Clients de l'application mobile [KYC-01..05, KYC-08]
// Un client se connecte par son numéro de téléphone (Firebase Auth). Il n'a aucun claim : ni rôle, ni
// emf_id (sinon les règles le prendraient pour du personnel de son EMF). Il n'écrit rien directement
// dans Firestore : l'inscription et le dépôt du dossier passent par ces fonctions, qui vérifient tout
// et journalisent. Le portail EMF voit ensuite le client et son dossier, et décide.

interface ClientConnecte {
  uid: string;
  /** Numéro vérifié par Firebase Auth, au format E.164 (+242…). */
  telephone: string;
}

function lireClient(auth: CallableRequest['auth']): ClientConnecte {
  const j = lireJeton(auth);
  if (j.roles.length > 0 || j.emf_id) throw new AccesRefuse('Réservé aux clients de l’application mobile.');
  const tel = auth?.token.phone_number;
  if (typeof tel !== 'string' || !/^\+\d{8,15}$/.test(tel)) throw new AccesRefuse('Numéro de téléphone non vérifié.');
  return { uid: j.uid, telephone: tel };
}

/** Écrit une entrée du journal d'audit dont l'acteur est un client (dans la transaction fournie). */
function journalClient(
  lot: FirebaseFirestore.Transaction,
  ref: FirebaseFirestore.DocumentReference,
  c: ClientConnecte,
  emfId: string,
  action: string,
  objetType: string,
  objetId: string,
  apres: unknown,
) {
  lot.set(ref, {
    horodatage: FieldValue.serverTimestamp(),
    acteur_type: 'CLIENT',
    acteur_id: c.uid,
    action,
    objet_type: objetType,
    objet_id: objetId,
    valeur_avant: null,
    valeur_apres: apres,
    emf_id: emfId,
  });
}

/** EMF partenaires ouverts aux inscriptions : informations publiques seulement. */
export const clientEmfDisponibles = appel(async (req) => {
  lireClient(req.auth);
  const snap = await getFirestore().collection('emf').where('statut', '==', 'ACTIF').get();
  return {
    emf: snap.docs
      .map((d) => {
        const e = d.data();
        return { id: d.id, sigle: e.sigle ?? d.id, raison_sociale: e.raison_sociale ?? '', ville: e.ville ?? null, numero_agrement_cobac: e.numero_agrement_cobac ?? null };
      })
      .sort((a, b) => String(a.sigle).localeCompare(String(b.sigle), 'fr')),
  };
});

/**
 * Inscription d'un client après la vérification de son numéro : fiche, acceptation des CGU et de la
 * politique de confidentialité (versions publiées), niveau KYC 1 (téléphone vérifié).
 */
export const clientInscrire = appel(async (req) => {
  const c = lireClient(req.auth);
  const v = validerInscription(req.data ?? {}, aujourdhuiBrazzaville());
  const db = getFirestore();
  const telephone = telephoneLisible(c.telephone);

  const emf = await db.doc(`emf/${v.emf_id}`).get();
  if (!emf.exists || emf.data()?.statut !== 'ACTIF') throw new HttpsError('failed-precondition', 'Cet EMF n’accepte pas d’inscriptions.');
  for (const [type, id] of Object.entries(v.acceptations)) {
    const d = await db.doc(`documents_legaux/${id}`).get();
    if (!d.exists || d.data()?.type !== type || d.data()?.statut !== 'PUBLIE') {
      throw new HttpsError('failed-precondition', 'Les conditions ont changé : relisez-les et acceptez la version en vigueur.');
    }
  }
  if (v.code_parrainage) {
    const amb = await db.doc(`ambassadeurs/${v.code_parrainage}`).get();
    if (!amb.exists || amb.data()?.statut !== 'ACTIF') throw new HttpsError('invalid-argument', 'Code de parrainage inconnu.');
  }
  const memeNumero = await db.collection('utilisateurs').where('telephone', '==', telephone).limit(1).get();
  if (!memeNumero.empty && memeNumero.docs[0].id !== c.uid) throw new HttpsError('already-exists', 'Un compte existe déjà pour ce numéro.');

  const fiche = db.doc(`utilisateurs/${c.uid}`);
  const journal = db.collection('journal_audit').doc();
  await db.runTransaction(async (t) => {
    if ((await t.get(fiche)).exists) throw new HttpsError('already-exists', 'Votre compte est déjà créé.');
    t.create(fiche, {
      emf_id: v.emf_id,
      telephone,
      email: null,
      nom: v.nom,
      prenoms: v.prenoms,
      date_naissance: v.date_naissance,
      sexe: v.sexe,
      adresse: null,
      ville: v.ville,
      quartier: v.quartier,
      profession: v.profession,
      langue: v.langue,
      niveau_kyc: 1,
      statut: 'EN_INSCRIPTION',
      compte_epargne: null,
      dernier_dossier_kyc: null,
      parrainage: v.code_parrainage ? { type: 'AMBASSADEUR', code: v.code_parrainage } : null,
      created_at: FieldValue.serverTimestamp(),
      updated_at: FieldValue.serverTimestamp(),
      updated_by: c.uid,
      audit_id: journal.id,
    });
    for (const [type, id] of Object.entries(v.acceptations)) {
      t.create(db.collection('consentements').doc(), {
        utilisateur_id: c.uid,
        type,
        document_legal_id: id,
        accepte: true,
        date: FieldValue.serverTimestamp(),
        canal: 'APP',
      });
    }
    journalClient(t, journal, c, v.emf_id, 'CLIENT_INSCRIT', 'CLIENT', c.uid, {
      emf_id: v.emf_id,
      nom: v.nom,
      prenoms: v.prenoms,
      ville: v.ville,
      documents_acceptes: v.acceptations,
      parrainage: v.code_parrainage,
    });
  });
  return { uid: c.uid, statut: 'EN_INSCRIPTION', niveau_kyc: 1 };
});

/**
 * Dépôt du dossier de vérification d'identité (niveau 2 ou 3). Les photos sont déjà dans Storage,
 * sous kyc/{emfId}/{uid}/{dossierId}/. Le dossier arrive dans la file « à traiter » du portail EMF.
 */
export const clientSoumettreKyc = appel(async (req) => {
  const c = lireClient(req.auth);
  const db = getFirestore();
  const fiche = await db.doc(`utilisateurs/${c.uid}`).get();
  if (!fiche.exists) throw new HttpsError('failed-precondition', 'Terminez d’abord votre inscription.');
  const f = fiche.data()!;
  if (['BLOQUE', 'SUSPENDU', 'CLOTURE'].includes(f.statut)) throw new HttpsError('failed-precondition', 'Votre compte ne permet pas cette demande. Contactez le support.');
  const v = validerDossierKyc(req.data ?? {}, { uid: c.uid, emfId: f.emf_id, niveauActuel: Number(f.niveau_kyc ?? 0), jour: aujourdhuiBrazzaville() });

  const enCours = await db.collection('dossiers_kyc').where('utilisateur_id', '==', c.uid).where('statut', '==', 'SOUMIS').limit(1).get();
  if (!enCours.empty) throw new HttpsError('failed-precondition', 'Un dossier est déjà en cours d’examen par votre EMF.');
  // Bucket nommé explicitement : l'émulateur des fonctions annonce par défaut l'ancien « .appspot.com ».
  const bucket = getStorage().bucket(`${process.env.GCLOUD_PROJECT}.firebasestorage.app`);
  for (const d of v.documents) {
    const [existe] = await bucket.file(d.chemin).exists();
    if (!existe) throw new HttpsError('failed-precondition', 'Une photo n’a pas été reçue. Renvoyez-la puis réessayez.');
  }

  const dossier = db.doc(`dossiers_kyc/${v.dossier_id}`);
  const journal = db.collection('journal_audit').doc();
  await db.runTransaction(async (t) => {
    if ((await t.get(dossier)).exists) throw new HttpsError('already-exists', 'Ce dossier a déjà été envoyé.');
    t.create(dossier, {
      utilisateur_id: c.uid,
      emf_id: f.emf_id,
      niveau_demande: v.niveau_demande,
      type_piece: v.type_piece,
      numero_piece: v.numero_piece,
      date_delivrance: v.date_delivrance,
      date_expiration: v.date_expiration,
      documents: v.documents,
      statut: 'SOUMIS',
      motif: null,
      revu_par: null,
      revu_le: null,
      soumis_le: FieldValue.serverTimestamp(),
      updated_at: FieldValue.serverTimestamp(),
      updated_by: c.uid,
      audit_id: journal.id,
    });
    journalClient(t, journal, c, f.emf_id, 'CLIENT_KYC_SOUMIS', 'CLIENT_KYC', c.uid, {
      dossier_id: v.dossier_id,
      niveau_demande: v.niveau_demande,
      type_piece: v.type_piece,
      documents: v.documents.map((d) => d.type),
    });
  });
  return { dossier_id: v.dossier_id, statut: 'SOUMIS' };
});

// ---------------------------------------------------------------- Automatisations KYC, double validation & LBC

/** Ouvre automatiquement le compte d'épargne client dans PostgreSQL dès qu'un dossier KYC est validé. */
// ---------------------------------------------------------------- Argent du client (application mobile)
// Solde, historique, dépôts et retraits mobile money [CPT-01..03]. Le client ne dépose et ne retire
// que depuis et vers SON numéro vérifié ; frais, plafonds et seuil de double validation sont ceux
// fixés par son EMF dans le portail.

interface ClientActif {
  c: ClientConnecte;
  emfId: string;
  fiche: FirebaseFirestore.DocumentData;
  compte: Compte | null;
}

/** Client inscrit, au compte non bloqué, avec son compte d'épargne s'il est ouvert. */
async function lireClientActif(req: CallableRequest<Record<string, unknown>>): Promise<ClientActif> {
  const c = lireClient(req.auth);
  const snap = await getFirestore().doc(`utilisateurs/${c.uid}`).get();
  if (!snap.exists) throw new HttpsError('failed-precondition', 'Terminez d’abord votre inscription.');
  const fiche = snap.data()!;
  const emfId = String(fiche.emf_id ?? '');
  if (!registreConfigure()) return { c, emfId, fiche, compte: null };
  const r = await (await registre()).query<Compte>(
    `SELECT * FROM comptes WHERE emf_id = $1 AND titulaire_id = $2 AND type = 'EPARGNE_CLIENT'`,
    [emfId, c.uid],
  );
  return { c, emfId, fiche, compte: r.rows[0] ?? null };
}

/** Refuse une opération si le compte n'est pas utilisable ; renvoie le compte. */
function exigerCompteUtilisable(a: ClientActif): Compte {
  if (['BLOQUE', 'SUSPENDU', 'CLOTURE'].includes(a.fiche.statut)) throw new HttpsError('failed-precondition', 'Votre compte ne permet pas cette opération. Contactez le support.');
  if (!a.compte || Number(a.fiche.niveau_kyc ?? 0) < 2) {
    throw new HttpsError('failed-precondition', 'Votre compte d’épargne sera ouvert dès que votre établissement aura vérifié votre identité.');
  }
  if (a.compte.statut !== 'OUVERT') throw new HttpsError('failed-precondition', 'Votre compte d’épargne est gelé. Contactez votre établissement.');
  return a.compte;
}

function exigerMobileMoney(): void {
  if (modeMobileMoney(process.env) === 'FERME') {
    throw new HttpsError('unavailable', 'Les dépôts et retraits mobile money ouvrent bientôt. Vous pouvez déposer en espèces à votre agence.');
  }
}

/** Frais et conditions d'un dépôt ou d'un retrait, avant que le client confirme. */
async function conditionsArgent(a: ClientActif, sens: SensArgent, montant: number) {
  const operateur = operateurDuNumero(a.c.telephone);
  if (!operateur) throw new HttpsError('failed-precondition', 'Votre numéro n’est pas un numéro MTN ou Airtel du Congo : le mobile money n’est pas possible.');
  const type = sens === 'DEPOT' ? 'DEPOT_MM' : 'RETRAIT_MM';
  const f = calculerFrais(await grilleFrais(a.emfId), type, operateur, montant);
  if (!f) throw new HttpsError('failed-precondition', 'Votre établissement n’a pas encore fixé ses frais pour ce montant. Essayez un autre montant ou contactez-le.');
  if (sens === 'DEPOT' && f.fraisClient >= montant) throw new HttpsError('failed-precondition', 'Montant trop faible : les frais dépassent le dépôt.');
  const emf = (await getFirestore().doc(`emf/${a.emfId}`).get()).data();
  const doubleValidation = sens === 'RETRAIT' && exigeDoubleValidation(montant, emf?.parametres?.seuil_retrait_double_validation);
  return {
    operateur,
    numero: telephoneLisible(a.c.telephone),
    frais: f.fraisClient,
    // Dépôt : ce qui arrive sur l'épargne. Retrait : ce qui quitte l'épargne (le client reçoit `montant`).
    credit: sens === 'DEPOT' ? montant - f.fraisClient : null,
    debit: sens === 'RETRAIT' ? montant + f.fraisClient : null,
    double_validation: doubleValidation,
    seuil: doubleValidation ? Number(emf?.parametres?.seuil_retrait_double_validation) : null,
  };
}

async function journalArgent(a: ClientActif, action: string, objetId: string, apres: unknown, objetType = 'OPERATION') {
  await getFirestore().collection('journal_audit').add({
    horodatage: FieldValue.serverTimestamp(),
    acteur_type: 'CLIENT',
    acteur_id: a.c.uid,
    action,
    objet_type: objetType,
    objet_id: objetId,
    valeur_avant: null,
    valeur_apres: apres,
    emf_id: a.emfId,
  });
}

/** Solde, coffres, historique et retraits en attente de validation du client connecté. */
export const clientCompte = appel(async (req) => {
  const a = await lireClientActif(req);
  const base = {
    ouvert: false,
    numero: (a.fiche.compte_epargne?.numero as string | undefined) ?? null,
    solde: 0,
    coffres: 0,
    operations: [] as unknown[],
    retraits_en_validation: [] as unknown[],
    operateur: operateurDuNumero(a.c.telephone),
    mobile_money: modeMobileMoney(process.env),
  };
  if (!a.compte) return { ...base, liste_coffres: [], conditions_coffres: null };
  const pool = await registre();
  const maintenant = new Date();
  // Déblocages anticipés dont le délai est écoulé : exécutés avant de lire les soldes.
  await executerDeblocagesEchus(pool, { maintenant, emfId: a.emfId, uid: a.c.uid });
  const [listeCoffres, conditionsCoffres] = await Promise.all([coffresDuClient(pool, a.emfId, a.c.uid), conditionsCoffresClient(a.emfId)]);
  const compteAJour = await lireCompte(pool, a.compte.id);
  const coffres = await pool.query<{ total: string }>(
    `SELECT coalesce(sum(solde), 0) AS total FROM comptes WHERE compte_parent_id = $1 AND type = 'COFFRE' AND statut <> 'CLOTURE'`,
    [a.compte.id],
  );
  const lignes = await historiqueClient(pool, a.compte.id, 30);
  const validations = await getFirestore()
    .collection('validations')
    .where('emf_id', '==', a.emfId)
    .where('objet.client_uid', '==', a.c.uid)
    .where('statut', '==', 'EN_ATTENTE')
    .get();
  return {
    ...base,
    ouvert: true,
    solde: Number(compteAJour.solde),
    coffres: Number(coffres.rows[0].total),
    liste_coffres: listeCoffres.map((k) => coffrePourClient(k, dateBrazzaville(maintenant))),
    conditions_coffres: conditionsCoffres,
    operations: lignes.map((l) => ({
      id: l.id,
      libelle: libelleOperation(l.type, l.effet, l.coffre_nom),
      coffre: l.coffre_nom,
      type: l.type,
      statut: statutClient(l.statut),
      montant: l.montant,
      frais: l.frais,
      effet: l.effet,
      operateur: l.operateur,
      motif: l.motif_echec,
      date: l.initiee_le.toISOString(),
    })),
    retraits_en_validation: validations.docs
      .filter((d) => d.data().type === 'RETRAIT_SEUIL')
      .map((d) => ({ id: d.id, montant: d.data().montant, demande_le: (d.data().created_at as Timestamp).toDate().toISOString() })),
  };
});

/** Aperçu d'un dépôt ou d'un retrait : frais, montant crédité ou débité, double validation. */
export const clientApercuArgent = appel(async (req) => {
  const d = req.data ?? {};
  const sens: SensArgent = d.sens === 'RETRAIT' ? 'RETRAIT' : 'DEPOT';
  const { montant } = validerDemandeArgent({ reference: 'apercu-0', montant: d.montant });
  const a = await lireClientActif(req);
  exigerCompteUtilisable(a);
  return { mobile_money: modeMobileMoney(process.env), ...(await conditionsArgent(a, sens, montant)) };
});

/**
 * Dépôt mobile money : l'opération est créée EN ATTENTE ; l'opérateur demande au client de valider
 * sur son téléphone (code secret), puis confirme. Le compte n'est crédité qu'à cette confirmation.
 */
export const clientDeposer = appel(async (req) => {
  const v = validerDemandeArgent(req.data ?? {});
  const a = await lireClientActif(req);
  const compte = exigerCompteUtilisable(a);
  exigerMobileMoney();
  const cond = await conditionsArgent(a, 'DEPOT', v.montant);
  const { operation, deja } = await demanderDepotMobileMoney(await registre(), {
    reference: `app-${a.c.uid}-${v.reference}`,
    emfId: a.emfId,
    operateur: cond.operateur,
    numero: a.c.telephone,
    compteClientId: compte.id,
    montant: v.montant,
    frais: cond.frais,
    initiateur: { type: 'UTILISATEUR', id: a.c.uid },
    plafonds: await plafondsDuNiveau(a.emfId, Number(a.fiche.niveau_kyc ?? 0)),
  });
  if (!deja) await journalArgent(a, 'CLIENT_DEPOT_DEMANDE', operation.id, { montant: v.montant, frais: cond.frais, operateur: cond.operateur });
  return { operation_id: operation.id, statut: statutClient(operation.statut), frais: cond.frais, credit: cond.credit, operateur: cond.operateur };
});

/**
 * Retrait mobile money vers le numéro du client. Au-delà du seuil de l'EMF, une demande de double
 * validation est créée dans le portail au lieu d'un retrait immédiat. Sinon, le montant et les frais
 * sont réservés tout de suite (refus si le solde ne suffit pas), puis versés par l'opérateur.
 */
export const clientRetirer = appel(async (req) => {
  const v = validerDemandeArgent(req.data ?? {});
  const a = await lireClientActif(req);
  const compte = exigerCompteUtilisable(a);
  exigerMobileMoney();
  const cond = await conditionsArgent(a, 'RETRAIT', v.montant);
  const plafonds = await plafondsDuNiveau(a.emfId, Number(a.fiche.niveau_kyc ?? 0));

  if (cond.double_validation) {
    if (!plafonds || typeof plafonds.retrait_max_operation !== 'number' || v.montant > plafonds.retrait_max_operation) {
      throw new HttpsError('failed-precondition', `Ce retrait dépasse le maximum autorisé pour votre niveau${plafonds?.retrait_max_operation ? ` (${plafonds.retrait_max_operation.toLocaleString('fr-FR')} FCFA)` : ''}.`);
    }
    if (Number(compte.solde) < cond.debit!) throw new HttpsError('failed-precondition', 'Solde insuffisant pour ce retrait.');
    const ref = getFirestore().doc(`validations/ret-${a.c.uid.slice(0, 20)}-${v.reference}`);
    const nom = `${a.fiche.prenoms ?? ''} ${a.fiche.nom ?? ''}`.trim();
    try {
      await ref.create({
        emf_id: a.emfId,
        type: 'RETRAIT_SEUIL',
        statut: 'EN_ATTENTE',
        montant: v.montant,
        objet: { client_nom: nom, client_uid: a.c.uid, operateur: cond.operateur, numero_mobile_money: cond.numero },
        demandeur: { type: 'CLIENT', uid: a.c.uid, nom },
        signatures_requises: 2,
        approbateurs: [],
        signatures: {},
        created_at: FieldValue.serverTimestamp(),
        expire_le: Timestamp.fromMillis(Date.now() + 48 * 3_600_000),
      });
      await journalArgent(a, 'CLIENT_RETRAIT_A_VALIDER', ref.id, { montant: v.montant, seuil: cond.seuil });
    } catch (e) {
      // Même demande rejouée (double appui) : la demande existe déjà, rien de plus.
      if ((e as { code?: number }).code !== 6) throw e;
    }
    return { validation_id: ref.id, statut: 'EN_VALIDATION', frais: 0, seuil: cond.seuil };
  }

  const { operation, deja } = await demanderRetraitMobileMoney(await registre(), {
    reference: `app-${a.c.uid}-${v.reference}`,
    emfId: a.emfId,
    operateur: cond.operateur,
    numero: a.c.telephone,
    compteClientId: compte.id,
    montant: v.montant,
    frais: cond.frais,
    initiateur: { type: 'UTILISATEUR', id: a.c.uid },
    plafonds,
  });
  if (!deja) await journalArgent(a, 'CLIENT_RETRAIT_DEMANDE', operation.id, { montant: v.montant, frais: cond.frais, operateur: cond.operateur });
  return { operation_id: operation.id, statut: statutClient(operation.statut), frais: cond.frais, debit: cond.debit, operateur: cond.operateur };
});

/**
 * ÉMULATEUR SEULEMENT : joue l'opérateur. Le client « valide sur son téléphone » (ou refuse) depuis
 * l'application de test ; la confirmation suit exactement le chemin d'un webhook signé.
 */
export const simulateurOperateur = appel(async (req) => {
  if (modeMobileMoney(process.env) !== 'SIMULATEUR') throw new HttpsError('permission-denied', 'Simulateur réservé aux émulateurs.');
  const c = lireClient(req.auth);
  const id = texte(req.data?.operation_id, 40);
  if (!id) throw new HttpsError('invalid-argument', 'Opération manquante.');
  const pool = await registre();
  const r = await pool.query<{ id: string; operateur: 'MTN' | 'AIRTEL'; montant: string; initiateur_id: string; statut: string }>(
    `SELECT o.id, o.operateur, o.montant, coalesce(p.initiateur_id, o.initiateur_id) AS initiateur_id, o.statut
       FROM operations o LEFT JOIN operations p ON p.id = o.operation_parente_id
      WHERE o.id::text = $1 AND o.type IN ('DEPOT_MM', 'RETRAIT_MM')`,
    [id],
  );
  const op = r.rows[0];
  if (!op || op.initiateur_id !== c.uid) throw new HttpsError('not-found', 'Opération introuvable.');
  const resultat = await traiterConfirmation(pool, {
    operateur: op.operateur,
    refExterne: `SIM-${randomUUID()}`,
    operationId: op.id,
    statut: req.data?.succes === false ? 'ECHEC' : 'SUCCES',
    montant: Number(op.montant),
    signatureValide: true,
    payload: { simulateur: true },
    motif: req.data?.succes === false ? 'Refusé sur le téléphone du client (simulation)' : undefined,
  });
  return { resultat };
});

// ---------------------------------------------------------------- Coffres du client
// Coffres d'épargne par objectif [COF-01..04] : l'argent passe de l'épargne au coffre et inversement,
// sans frais ; seul le déblocage anticipé d'un coffre bloqué suit le délai et les frais de l'EMF [RG-08].

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function exigerCoffreId(v: unknown): string {
  if (typeof v !== 'string' || !UUID.test(v)) throw new HttpsError('invalid-argument', 'Coffre manquant.');
  return v;
}

/** Nombre de coffres permis (offre Gratuit, la seule ouverte aux clients pour l'instant), délai et frais de l'EMF. */
async function conditionsCoffresClient(emfId: string) {
  const db = getFirestore();
  const [offre, emf] = await Promise.all([db.collection('offres').where('code', '==', 'GRATUIT').limit(1).get(), db.doc(`emf/${emfId}`).get()]);
  return { ...parametresDeblocage(emf.data()?.parametres), limite: limiteCoffres(offre.docs[0]?.data().droits) };
}

function coffrePourClient(k: CoffreAvecDemande, aujourdhui: string) {
  return {
    id: k.id,
    nom: k.nom,
    categorie: k.categorie,
    objectif: k.montant_objectif,
    date_cible: k.date_cible,
    bloque: k.est_bloque,
    libre: coffreLibre(k, aujourdhui),
    solde: k.solde,
    cree_le: k.cree_le.toISOString(),
    demande: k.demande
      ? { montant: k.demande.montant, frais: k.demande.frais, net: k.demande.montant - k.demande.frais, disponible_le: k.demande.disponible_le.toISOString() }
      : null,
  };
}

export const clientCreerCoffre = appel(async (req) => {
  const maintenant = new Date();
  const v = validerNouveauCoffre(req.data ?? {}, dateBrazzaville(maintenant));
  const a = await lireClientActif(req);
  const compte = exigerCompteUtilisable(a);
  const { limite } = await conditionsCoffresClient(a.emfId);
  const { coffre, deja } = await creerCoffre(await registre(), {
    ...v,
    reference: `cof-${a.c.uid}-${v.reference}`,
    emfId: a.emfId,
    uid: a.c.uid,
    compteEpargneId: compte.id,
    limite,
  });
  if (!deja) {
    await journalArgent(a, 'CLIENT_COFFRE_CREE', coffre.id, { nom: v.nom, categorie: v.categorie, objectif: v.objectif, date_cible: v.date_cible, bloque: v.bloque }, 'COFFRE');
  }
  return coffrePourClient({ ...coffre, demande: null }, dateBrazzaville(maintenant));
});

export const clientAlimenterCoffre = appel(async (req) => {
  const reference = exigerReference(req.data?.reference);
  const montant = exigerMontant(req.data?.montant);
  const coffreId = exigerCoffreId(req.data?.coffre_id);
  const a = await lireClientActif(req);
  const compte = exigerCompteUtilisable(a);
  const { operation, deja } = await alimenterCoffreClient(await registre(), {
    reference: `cofa-${a.c.uid}-${reference}`,
    emfId: a.emfId,
    uid: a.c.uid,
    compteEpargneId: compte.id,
    coffreId,
    montant,
  });
  if (!deja) await journalArgent(a, 'CLIENT_COFFRE_ALIMENTE', operation.id, { coffre_id: coffreId, montant });
  return { operation_id: operation.id, statut: statutClient(operation.statut) };
});

export const clientRetirerCoffre = appel(async (req) => {
  const reference = exigerReference(req.data?.reference);
  const montant = exigerMontant(req.data?.montant);
  const coffreId = exigerCoffreId(req.data?.coffre_id);
  const a = await lireClientActif(req);
  exigerCompteUtilisable(a);
  const maintenant = new Date();
  const conditions = await conditionsCoffresClient(a.emfId);
  const r = await retirerDuCoffre(await registre(), {
    reference: `cofr-${a.c.uid}-${reference}`,
    emfId: a.emfId,
    uid: a.c.uid,
    coffreId,
    montant,
    maintenant,
    aujourdhui: dateBrazzaville(maintenant),
    conditions,
  });
  if (r.mode === 'IMMEDIAT') {
    if (!r.deja) await journalArgent(a, 'CLIENT_COFFRE_RETRAIT', r.operation.id, { coffre_id: coffreId, montant });
    return { mode: r.mode, statut: 'REUSSIE', montant, frais: 0, net: montant, disponible_le: null };
  }
  if (!r.deja) {
    await journalArgent(a, 'CLIENT_COFFRE_DEBLOCAGE_ANTICIPE', r.demande.id, { coffre_id: coffreId, montant, frais: r.demande.frais, delai_jours: r.demande.delai_jours }, 'DEMANDE_DEBLOCAGE');
  }
  return {
    mode: r.mode,
    statut: r.demande.statut === 'EXECUTEE' ? 'REUSSIE' : 'EN_DELAI',
    montant,
    frais: r.demande.frais,
    net: montant - r.demande.frais,
    disponible_le: r.demande.disponible_le.toISOString(),
  };
});

export const clientAnnulerDeblocage = appel(async (req) => {
  const coffreId = exigerCoffreId(req.data?.coffre_id);
  const a = await lireClientActif(req);
  exigerCompteUtilisable(a);
  const d = await annulerDeblocage(await registre(), { emfId: a.emfId, uid: a.c.uid, coffreId });
  await journalArgent(a, 'CLIENT_COFFRE_DEBLOCAGE_ANNULE', d.id, { coffre_id: coffreId, montant: d.montant }, 'DEMANDE_DEBLOCAGE');
  return { statut: d.statut };
});

export const clientCloturerCoffre = appel(async (req) => {
  const coffreId = exigerCoffreId(req.data?.coffre_id);
  const a = await lireClientActif(req);
  exigerCompteUtilisable(a);
  await cloturerCoffre(await registre(), { emfId: a.emfId, uid: a.c.uid, coffreId });
  await journalArgent(a, 'CLIENT_COFFRE_CLOTURE', coffreId, null, 'COFFRE');
  return { statut: 'CLOTURE' };
});

export const onDossierKycValide = onDocumentUpdated('dossiers_kyc/{dossierId}', async (event) => {
  const avant = event.data?.before.data();
  const apres = event.data?.after.data();
  if (!apres || apres.statut !== 'VALIDE' || avant?.statut === 'VALIDE') return;

  const emfId = typeof apres.emf_id === 'string' ? apres.emf_id : null;
  const clientUid = typeof apres.utilisateur_id === 'string' ? apres.utilisateur_id : null;
  if (!emfId || !clientUid) return;

  const db = getFirestore();
  // Contrôle des listes de sanctions et PPE dès la validation de l'identité [KYC-06] (indépendant du registre).
  try {
    await criblerClients(db, emfId, [clientUid]);
  } catch (e) {
    console.error('Criblage des listes échoué', clientUid, e);
  }
  if (!registreConfigure()) return;
  try {
    const clientSnap = await db.doc(`utilisateurs/${clientUid}`).get();
    const numero = typeof clientSnap.data()?.compte_epargne?.numero === 'string' ? clientSnap.data()!.compte_epargne.numero : null;
    const { compte, deja } = await ouvrirCompteEpargneClient(await registre(), {
      emfId,
      clientUid,
      refCoreBanking: numero,
    });
    if (!deja) {
      await db.collection('journal_audit').add({
        horodatage: FieldValue.serverTimestamp(),
        acteur_type: 'SYSTEME',
        acteur_id: 'ouverture-kyc',
        action: 'COMPTE_REGISTRE_OUVERT',
        objet_type: 'COMPTE',
        objet_id: compte.id,
        valeur_avant: null,
        valeur_apres: { client_uid: clientUid, ref_core_banking: compte.ref_core_banking },
        emf_id: emfId,
      });
    }
  } catch (e) {
    console.error('Ouverture automatique de compte KYC échouée', event.params.dossierId, e);
  }
});

/** Exécute dans le registre financier une demande à double validation dès qu'elle est approuvée. */
export const onValidationApprouvee = onDocumentUpdated('validations/{validationId}', async (event) => {
  const avant = event.data?.before.data();
  const apres = event.data?.after.data();
  if (!apres || apres.statut !== 'APPROUVEE' || avant?.statut === 'APPROUVEE') return;
  if (apres.execution) return;
  if (!registreConfigure()) return;

  const validationId = event.params.validationId;
  const emfId = typeof apres.emf_id === 'string' ? apres.emf_id : null;
  const type = apres.type as DemandeValidationEntree['type'];
  if (!emfId || !type) return;

  const db = getFirestore();
  const ref = db.doc(`validations/${validationId}`);
  try {
    const res = await executerValidationApprouvee(await registre(), validationId, {
      emf_id: emfId,
      type,
      montant: Number(apres.montant),
      objet: (apres.objet ?? {}) as DemandeValidationEntree['objet'],
    });
    await ref.update({
      execution: {
        statut: res.statut,
        operation_id: res.operation_id,
        execute_le: FieldValue.serverTimestamp(),
      },
    });
    await db.collection('journal_audit').add({
      horodatage: FieldValue.serverTimestamp(),
      acteur_type: 'SYSTEME',
      acteur_id: 'double-validation',
      action: 'VALIDATION_EXECUTEE',
      objet_type: 'VALIDATION',
      objet_id: validationId,
      valeur_avant: null,
      valeur_apres: { statut: res.statut, operation_id: res.operation_id, type, montant: apres.montant },
      emf_id: emfId,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Erreur d’exécution dans le registre.';
    console.error('Exécution validation échouée', validationId, e);
    await ref.update({
      execution: {
        statut: 'ECHEC',
        message: msg,
        execute_le: FieldValue.serverTimestamp(),
      },
    });
    await db.collection('journal_audit').add({
      horodatage: FieldValue.serverTimestamp(),
      acteur_type: 'SYSTEME',
      acteur_id: 'double-validation',
      action: 'VALIDATION_EXECUTION_ECHOUEE',
      objet_type: 'VALIDATION',
      objet_id: validationId,
      valeur_avant: null,
      valeur_apres: { message: msg, type, montant: apres.montant },
      emf_id: emfId,
    });
  }
});

/** Lance une analyse anti-blanchiment immédiate sur les opérations d'un EMF [EMF-05, SFD-08]. */
export const lbcAnalyserEmf = appel(async (req) => {
  const j = lireJeton(req.auth);
  const emfId = emfPourAnalyseLbc(j, texte(req.data?.emfId, 64));
  return analyserLbcEmf(await registre(), getFirestore(), emfId);
});

/**
 * Réveil de l'analyse nocturne (02h00 heure de Brazzaville). Cloud Scheduler n'existe pas en
 * africa-south1 : ce réveil tourne en Europe et ne publie qu'un signal vide, sans aucune donnée.
 */
const SUJET_LBC_NUIT = 'lbc-analyse-nuit';
export const lbcReveilNuit = onSchedule(
  { region: 'europe-west1', schedule: 'every day 02:00', timeZone: 'Africa/Brazzaville', secrets: [] },
  async () => {
    const { PubSub } = await import('@google-cloud/pubsub');
    await new PubSub().topic(SUJET_LBC_NUIT).publishMessage({ json: { declenche_le: new Date().toISOString() } });
  },
);

/** Analyse anti-blanchiment nocturne de tous les EMF actifs, en africa-south1 avec le registre. */
export const lbcAnalyserNuit = onMessagePublished(SUJET_LBC_NUIT, async () => {
  const db = getFirestore();
  await executerParEmf(
    db,
    'ANALYSE_LBC_NUIT',
    async () => (await db.collection('emf').where('statut', '==', 'ACTIF').get()).docs.map((d) => d.id),
    async (emfId) => {
      if (registreConfigure()) {
        await analyserLbcEmf(await registre(), db, emfId);
        return 'COMPLET';
      }
      // Sans registre, au moins le contrôle des listes (les listes changent indépendamment des opérations).
      await criblerClients(db, emfId);
      return 'PARTIEL';
    },
  );
});

/**
 * Déblocages anticipés de coffres arrivés à échéance [RG-08], exécutés chaque nuit au même signal
 * que l'analyse LBC (en plus de l'exécution à la prochaine ouverture de l'application par le client).
 */
export const coffresDeblocagesNuit = onMessagePublished(SUJET_LBC_NUIT, async () => {
  if (!registreConfigure()) return;
  const n = await executerDeblocagesEchus(await registre(), { maintenant: new Date() });
  if (n) console.log(`Déblocages de coffres exécutés : ${n}`);
});

// ---------------------------------------------------------------- Guichet de l'EMF [EMF-02, CPT-04, KYC-07]

/** Grille de frais active de l'EMF (référentiel Firestore). */
async function grilleFrais(emfId: string): Promise<LigneFrais[]> {
  const snap = await getFirestore().collection(`emf/${emfId}/grilles_frais`).get();
  return snap.docs.map((d) => d.data() as LigneFrais);
}

/** Plafonds du niveau KYC d'un client, ou null s'ils ne sont pas définis. */
async function plafondsDuNiveau(emfId: string, niveau: number): Promise<PlafondsDepot | null> {
  const snap = await getFirestore().collection(`emf/${emfId}/plafonds_kyc`).where('niveau', '==', niveau).limit(1).get();
  return snap.empty ? null : (snap.docs[0].data() as PlafondsDepot);
}

/** Client titulaire d'un compte d'épargne de l'EMF (niveau de vérification et nom pour le journal). */
async function clientDuCompte(emfId: string, compteId: string) {
  const compte = await lireCompte(await registre(), compteId);
  if (compte.emf_id !== emfId || compte.type !== 'EPARGNE_CLIENT') throw new HttpsError('invalid-argument', 'Ce compte n’est pas un compte d’épargne de votre EMF.');
  const fiche = (await getFirestore().doc(`utilisateurs/${compte.titulaire_id}`).get()).data();
  if (!fiche) throw new HttpsError('failed-precondition', 'Client introuvable.');
  return { compte, uid: compte.titulaire_id, niveau: Number(fiche.niveau_kyc ?? 0), statut: fiche.statut as string | undefined };
}

/** Aperçu avant validation : frais selon la grille et somme créditée au client. */
export const guichetApercu = appel(async (req) => {
  const emfId = emfDuGuichet(lireJeton(req.auth));
  const montant = req.data?.montant;
  if (typeof montant !== 'number' || !Number.isSafeInteger(montant) || montant <= 0) throw new HttpsError('invalid-argument', 'Montant invalide.');
  const f = calculerFrais(await grilleFrais(emfId), 'DEPOT_ESPECES', null, montant);
  if (!f) return { possible: false, message: 'La grille de frais de l’EMF ne couvre pas ce montant pour un dépôt en espèces.' };
  return { possible: true, frais: f.frais, payeur: f.payeur, fraisClient: f.fraisClient, credit: montant - f.fraisClient };
});

/**
 * Dépôt en espèces encaissé au guichet. Les frais sont recalculés ici, les plafonds du niveau KYC
 * vérifiés dans la transaction. `reference` (générée par le navigateur) rend le double clic sans effet.
 */
export const guichetDeposer = appel(async (req) => {
  const j = lireJeton(req.auth);
  const emfId = emfDuGuichet(j);
  const d = req.data ?? {};
  const reference = texte(d.reference, 80);
  const compteId = texte(d.compteId, 36);
  const montant = d.montant;
  if (!reference || reference.length < 8 || !compteId) throw new HttpsError('invalid-argument', 'Demande incomplète.');
  if (typeof montant !== 'number' || !Number.isSafeInteger(montant) || montant <= 0) throw new HttpsError('invalid-argument', 'Montant invalide.');
  const note = typeof d.note === 'string' ? d.note.trim().slice(0, 120) : undefined;

  const client = await clientDuCompte(emfId, compteId);
  if (client.statut && client.statut !== 'ACTIF') throw new HttpsError('failed-precondition', 'Le client n’est pas actif.');
  const f = calculerFrais(await grilleFrais(emfId), 'DEPOT_ESPECES', null, montant);
  if (!f) throw new HttpsError('failed-precondition', 'La grille de frais de l’EMF ne couvre pas ce montant pour un dépôt en espèces.');

  const { operation, deja } = await deposerEspecesGuichet(await registre(), {
    reference: `guichet-${reference}`,
    emfId,
    compteClientId: compteId,
    montant,
    frais: f.fraisClient,
    initiateur: { type: 'PERSONNEL', id: j.uid },
    note,
    plafonds: await plafondsDuNiveau(emfId, client.niveau),
  });
  if (!deja) {
    await journaliser(j, emfId, 'DEPOT_GUICHET', operation.id, { client_uid: client.uid, montant, frais: f.fraisClient, note: note ?? null }, 'OPERATION');
  }
  return { operationId: operation.id, statut: operation.statut, frais: f.fraisClient, credit: montant - f.fraisClient, deja };
});

// ---------------------------------------------------------------- Confirmations des opérateurs [RG-02, SFD-01, SFD-02]

/**
 * Point d'entrée HTTP des notifications MTN MoMo et Airtel Money. Seul un message signé avec le
 * secret partagé (WEBHOOK_SECRET_MTN / WEBHOOK_SECRET_AIRTEL, Secret Manager en ligne) crédite un compte.
 */
function webhook(operateur: 'MTN' | 'AIRTEL') {
  return onRequest({ maxInstances: 20 }, async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).json({ resultat: 'METHODE_NON_AUTORISEE' });
      return;
    }
    try {
      const r = await traiterWebhookOperateur(await registre(), {
        operateur,
        corpsBrut: req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {})),
        corps: req.body,
        signatureRecue: signatureDepuisEntetes(req.headers, operateur),
        secret: process.env[operateur === 'MTN' ? 'WEBHOOK_SECRET_MTN' : 'WEBHOOK_SECRET_AIRTEL'],
      });
      if (r.codeHttp >= 400) console.warn(`Webhook ${operateur} refusé`, r.resultat, r.message ?? '');
      res.status(r.codeHttp).json({ resultat: r.resultat });
    } catch (e) {
      console.error(`Webhook ${operateur} en erreur`, e);
      // 500 : l'opérateur renverra la notification ; le traitement est idempotent.
      res.status(500).json({ resultat: 'ERREUR_INTERNE' });
    }
  });
}

export const webhookMtn = webhook('MTN');
export const webhookAirtel = webhook('AIRTEL');
