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
import { AccesRefuse, emfDuGestionnaire, lireJeton, perimetreRegistre, peutSuperviser, type Jeton } from './acces.ts';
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
async function journaliser(j: Jeton, emfId: string, action: string, objetId: string, apres: unknown) {
  try {
    await getFirestore().collection('journal_audit').add({
      horodatage: FieldValue.serverTimestamp(),
      acteur_type: 'PERSONNEL',
      acteur_id: j.uid,
      action,
      objet_type: 'RAPPROCHEMENT',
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
