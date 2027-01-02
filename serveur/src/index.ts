/**
 * Cloud Functions de NTÊMO Fin : la seule porte d'accès au registre financier depuis le web.
 * Chaque appel : jeton vérifié par Firebase → périmètre déterminé par le rôle (acces.ts) →
 * lecture limitée à ce périmètre. Le navigateur ne parle jamais à PostgreSQL.
 *
 * Connexion au registre : REGISTRE_URL en local, instance Cloud SQL (REGISTRE_INSTANCE + secret REGISTRE_MDP) en ligne.
 * - Émulateur : serveur/.env.local (écrit par outils/pg-dev.ts).
 * - En ligne : secret Secret Manager (Cloud SQL), à brancher avec le passage au forfait Blaze.
 */
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { getMessaging } from 'firebase-admin/messaging';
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
  emfDuPersonnelClients,
  emfPourAnalyseLbc,
  estAdminNtemo,
  exigerSuperAdmin,
  lireJeton,
  perimetreFacturation,
  perimetreRegistre,
  peutSuperviser,
  type Jeton,
} from './acces.ts';
import {
  ErreurClient,
  telephoneE164,
  telephoneLisible,
  validerDossierKyc,
  validerIdentite,
  validerInscription,
  validerMotDePasse,
  validerTelephone,
  type IdentiteValidee,
  type InscriptionValidee,
} from './clients.ts';
import { apresEchec, MESSAGE_IDENTIFIANTS, minutesDeBlocage, verifierTurnstile, type EtatMotDePasse } from './connexionClient.ts';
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
import { cloturerCompteEpargne, confirmationValide, etatRegistre, MOT_CONFIRMATION, obstaclesSuppression } from './suppressionCompte.ts';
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
  contribuerCollecteDepuisEpargne,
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
import {
  bornesMois,
  construireReleve,
  LIGNES_MAX,
  lirePeriode,
  numeroReleve,
  periodesDisponibles,
  coffresDuReleve,
  idCopieReleve,
  moisPrecedent,
  moisTermine,
  ouvertAvantFin,
  releveInclus,
  type EcritureReleve,
} from './releveClient.ts';
import { signatureDepuisEntetes, traiterWebhookOperateur } from './webhooks.ts';
import { notificationDecisionKyc, notificationRappelKyc, rappelKycDu, RAPPELS_KYC_JOURS_MAX, type DecisionKyc } from './rappelsKyc.ts';
import { messageIndisponible, nettoyerControlesAppareil, syntheseVerification, type ReponseVision } from './verificationPiece.ts';
import {
  alimenterCoffreClient,
  annulerDeblocage,
  arreterPartage,
  cloturerCoffre,
  coffreParCode,
  coffresDuClient,
  coffresRejoints,
  creerCoffre,
  executerDeblocagesEchus,
  executerInteretsDus,
  mouvementsCoffresPeriode,
  interetsDuCoffre,
  participantsDuCoffre,
  partagerCoffre,
  rejoindreCoffre,
  retirerDuCoffre,
  retirerParticipant,
  verseParProprietaire,
  type Coffre,
  type CoffreAvecDemande,
  type InteretsVerses,
} from './coffres.ts';
import {
  aPrevenirLaVeille, apresTentative, estDu, idVersement, lendemain, prochaineDate, ProgrammationInvalide, referenceVersementDe, validerProgrammation, vueVersement,
  type ResultatVersement, type VersementProgramme,
} from './versementsProgrammes.ts';
import {
  coffreLibre,
  dateBrazzaville,
  ErreurCoffre,
  exigerMontant,
  exigerReference,
  COFFRES_REJOINTS_MAX,
  limiteCoffres,
  parametresDeblocage,
  PARTICIPANTS_MAX,
  tauxRemuneration,
  validerNouveauCoffre,
} from './coffreClient.ts';
import { etatCycle, tirageAuSort, type EtatCycle } from './moteurTontine.ts';
import {
  aDebloquer,
  cleCorrecte,
  ECHECS_MAX,
  etatBlocages,
  empreintePin,
  FRAICHEUR_CONNEXION_SECONDES,
  lirePinSaisi,
  memePiece,
  messageEchec,
  nouvelleCleBiometrie,
  pieceMasquee,
  pinCorrect,
  validerAppareilId,
  validerDeblocage,
  validerPin,
} from './securiteClient.ts';
import { mouvementTontine, paiementsTontine, type PaiementTontine } from './tontines.ts';
import {
  cleNotification, notificationCoffre, notificationCollecte, notificationReclamation, notificationReleve, notificationSecurite, notificationTontine, nouveauxInvites, rappelsCotisation,
  typeNotificationReclamation, type Notification, type TypeCollecte, type TypeSecurite, type TypeTontine,
} from './notifications.ts';
import { retirerCollecteVersEpargne, soldeCollecte } from './collectes.ts';
import {
  collecteOuverte,
  commissionRetrait,
  ErreurCollecte,
  exigerMontantContribution,
  idCollecte,
  idRetrait,
  retraitEnCours,
  validerNouvelleCollecte,
  type CollecteDoc,
  type RetraitDoc,
  type ValidationRetrait,
} from './collecteClient.ts';
import {
  accepterInvitation,
  actionsAutomatiques,
  ajouterInvitation,
  avertissementsRetards,
  cotisationsAPrelever,
  dejaServi,
  exclureMembre,
  garderMembre,
  idTontine,
  normaliserCode,
  nouveauCode,
  parametresMoteur,
  penaliteFcfa,
  prochaineCotisation,
  referenceAction,
  referenceCotisation,
  retirerInvitation,
  signalementsRetards,
  tauxCommission,
  validerNouvelleTontine,
  type DemandeDoc,
  type MembreDoc,
  type RegleCommission,
  type TontineDoc,
} from './tontineClient.ts';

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
// Un client se connecte par son numéro de téléphone et son mot de passe (jeton remis par le serveur),
// ou par son compte Google (décision du 09/12/2026 : plus de code SMS, voir docs/decisions/002). Il
// n'a aucun claim : ni rôle, ni emf_id (sinon les règles le prendraient pour du personnel de son EMF).
// Il n'écrit rien directement dans Firestore : l'inscription et le dépôt du dossier passent par ces
// fonctions, qui vérifient tout et journalisent. Le portail EMF voit ensuite le client et son
// dossier, confirme son numéro de téléphone, et décide.

/** Clé secrète Cloudflare Turnstile (« je ne suis pas un robot »). */
const TURNSTILE_SECRET = defineSecret('TURNSTILE_SECRET');
const emulateur = () => process.env.FUNCTIONS_EMULATOR === 'true';
/** Fonctions qui vérifient le test anti-robot : elles ont besoin du secret Turnstile. */
const AVEC_TURNSTILE: CallableOptions = { secrets: [REGISTRE_MDP, TURNSTILE_SECRET] };

async function exigerHumain(req: CallableRequest, action: string): Promise<void> {
  await verifierTurnstile(req.data?.turnstile, {
    secret: emulateur() ? null : TURNSTILE_SECRET.value(),
    emulateur: emulateur(),
    action,
    ip: req.rawRequest?.ip ?? null,
  });
}

interface ClientConnecte {
  uid: string;
  /** Numéro du client au format E.164 (+242…), lu dans sa fiche (vide avant l'inscription). */
  telephone: string;
}

/**
 * Client de l'application : connecté par mot de passe (jeton remis par clientConnexion, « custom »)
 * ou par Google. Les autres moyens (e-mail et mot de passe du personnel, anonyme) sont refusés.
 */
function lireClient(auth: CallableRequest['auth']): ClientConnecte {
  const j = lireJeton(auth);
  if (j.roles.length > 0 || j.emf_id) throw new AccesRefuse('Réservé aux clients de l’application mobile.');
  const fournisseur = (auth?.token.firebase as { sign_in_provider?: string } | undefined)?.sign_in_provider;
  if (fournisseur !== 'custom' && fournisseur !== 'google.com') throw new AccesRefuse('Connectez-vous avec votre numéro et votre mot de passe, ou avec Google.');
  return { uid: j.uid, telephone: '' };
}

/** Un numéro de téléphone = un seul compte client : document réservé dans la même transaction que la fiche. */
const telephoneRef = (e164: string) => getFirestore().doc(`telephones_clients/${e164}`);

/** Journal d'audit d'un client (dans la transaction fournie). */
function journalClient(
  lot: FirebaseFirestore.Transaction,
  ref: FirebaseFirestore.DocumentReference,
  c: { uid: string },
  emfId: string | null,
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

/** EMF partenaires ouverts aux inscriptions : informations publiques, lisibles avant toute connexion. */
export const clientEmfDisponibles = appel(async () => {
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

/** L'établissement choisi par le client accepte-t-il de nouveaux clients ? */
async function exigerEmfOuvert(emfId: string): Promise<void> {
  const emf = await getFirestore().doc(`emf/${emfId}`).get();
  if (!emf.exists || emf.data()?.statut !== 'ACTIF') throw new HttpsError('failed-precondition', 'Cet établissement n’accepte pas de nouveaux clients.');
}

/** Champs de la fiche remplis par l'identité complète (inscription ancienne formule, ou dossier KYC). */
const champsIdentite = (i: IdentiteValidee | null) => ({
  emf_id: i?.emf_id ?? null,
  nom: i?.nom ?? null,
  sexe: i?.sexe ?? null,
  ville: i?.ville ?? null,
  quartier: i?.quartier ?? null,
  profession: i?.profession ?? null,
});

/** Contrôles de l'inscription qui lisent la base : EMF ouvert, conditions en vigueur, parrainage, numéro libre. */
async function controlerInscription(v: InscriptionValidee, e164: string, uid: string | null): Promise<void> {
  const db = getFirestore();
  if (v.identite) await exigerEmfOuvert(v.identite.emf_id);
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
  const pris = (await telephoneRef(e164).get()).exists;
  const memeNumero = await db.collection('utilisateurs').where('telephone', '==', telephoneLisible(e164)).limit(10).get();
  // Une fiche supprimée par son client (statut CLOTURE) reste chez l'EMF mais libère le numéro.
  const autre = memeNumero.docs.find((d) => d.id !== uid && d.data().statut !== 'CLOTURE');
  if (pris || autre) throw new HttpsError('already-exists', 'Un compte existe déjà pour ce numéro. Connectez-vous, ou utilisez « Mot de passe oublié ».');
}

/**
 * Écrit l'inscription dans une transaction : numéro réservé, fiche (niveau 1 : inscrit, numéro à
 * confirmer par l'EMF), consentements, journal ; et l'empreinte du mot de passe s'il y en a un.
 * Sans identité complète, l'établissement, le nom et l'adresse restent vides : le client les
 * donne avec son dossier d'identité, quand il ouvre son compte d'épargne.
 */
async function ecrireInscription(uid: string, e164: string, v: InscriptionValidee, x: { fournisseur: 'TELEPHONE' | 'GOOGLE'; email: string | null; mdp?: { sel: string; empreinte: string } }) {
  const db = getFirestore();
  const fiche = db.doc(`utilisateurs/${uid}`);
  const numero = telephoneRef(e164);
  const journal = db.collection('journal_audit').doc();
  await db.runTransaction(async (t) => {
    const [f, n] = await Promise.all([t.get(fiche), t.get(numero)]);
    if (f.exists) throw new HttpsError('already-exists', 'Votre compte est déjà créé.');
    if (n.exists) throw new HttpsError('already-exists', 'Un compte existe déjà pour ce numéro. Connectez-vous, ou utilisez « Mot de passe oublié ».');
    t.create(numero, { uid, cree_le: FieldValue.serverTimestamp() });
    t.create(fiche, {
      ...champsIdentite(v.identite),
      telephone: telephoneLisible(e164),
      telephone_confirme: false,
      fournisseur_connexion: x.fournisseur,
      email: x.email,
      prenoms: v.identite?.prenoms ?? v.prenoms,
      date_naissance: v.date_naissance,
      adresse: null,
      langue: v.langue,
      niveau_kyc: 1,
      statut: 'EN_INSCRIPTION',
      compte_epargne: null,
      dernier_dossier_kyc: null,
      parrainage: v.code_parrainage ? { type: 'AMBASSADEUR', code: v.code_parrainage } : null,
      created_at: FieldValue.serverTimestamp(),
      updated_at: FieldValue.serverTimestamp(),
      updated_by: uid,
      audit_id: journal.id,
    });
    if (x.mdp) {
      t.set(securiteRef(uid), { mdp_sel: x.mdp.sel, mdp_empreinte: x.mdp.empreinte, mdp_echecs: 0, mdp_bloque_jusqu: null, maj_le: FieldValue.serverTimestamp() }, { merge: true });
    }
    for (const [type, id] of Object.entries(v.acceptations)) {
      t.create(db.collection('consentements').doc(), {
        utilisateur_id: uid,
        type,
        document_legal_id: id,
        accepte: true,
        date: FieldValue.serverTimestamp(),
        canal: 'APP',
      });
    }
    journalClient(t, journal, { uid }, v.identite?.emf_id ?? null, 'CLIENT_INSCRIT', 'CLIENT', uid, {
      emf_id: v.identite?.emf_id ?? null,
      nom: v.identite?.nom ?? null,
      prenoms: v.prenoms,
      ville: v.identite?.ville ?? null,
      connexion: x.fournisseur,
      documents_acceptes: v.acceptations,
      parrainage: v.code_parrainage,
    });
  });
}

/** Jeton de connexion Firebase remis au client après la vérification de son mot de passe. */
const jetonConnexion = (uid: string) => getAuth().createCustomToken(uid);

/**
 * Création d'un compte par numéro de téléphone et mot de passe [KYC-01] : formulaire court, test
 * « je ne suis pas un robot ». Le numéro n'est pas vérifié par SMS : l'EMF le confirme avec le client
 * avant d'ouvrir son compte d'épargne. Renvoie le jeton de connexion.
 */
export const clientCreerCompte = appel(async (req) => {
  if (req.auth) throw new HttpsError('failed-precondition', 'Vous êtes déjà connecté.');
  const d = req.data ?? {};
  const e164 = validerTelephone(d.telephone);
  const mdp = validerMotDePasse(d.mot_de_passe);
  const v = validerInscription(d, aujourdhuiBrazzaville());
  await exigerHumain(req, 'inscription');
  await controlerInscription(v, e164, null);
  const empreinte = await empreintePin(mdp);
  const auth = getAuth();
  const u = await auth.createUser({ displayName: v.identite ? `${v.identite.prenoms} ${v.identite.nom}` : v.prenoms });
  try {
    await ecrireInscription(u.uid, e164, v, { fournisseur: 'TELEPHONE', email: null, mdp: empreinte });
  } catch (e) {
    await auth.deleteUser(u.uid).catch(() => undefined);
    throw e;
  }
  return { uid: u.uid, jeton: await jetonConnexion(u.uid) };
}, AVEC_TURNSTILE);

/**
 * Inscription après une connexion Google : même formulaire court, avec le numéro de téléphone, et le même
 * test « je ne suis pas un robot ».
 */
export const clientInscrire = appel(async (req) => {
  const c = lireClient(req.auth);
  const fournisseur = (req.auth?.token.firebase as { sign_in_provider?: string } | undefined)?.sign_in_provider;
  if (fournisseur !== 'google.com') throw new HttpsError('failed-precondition', 'Votre compte est déjà créé.');
  const d = req.data ?? {};
  const e164 = validerTelephone(d.telephone);
  const v = validerInscription(d, aujourdhuiBrazzaville());
  await exigerHumain(req, 'inscription');
  await controlerInscription(v, e164, c.uid);
  const email = typeof req.auth?.token.email === 'string' ? req.auth.token.email : null;
  await ecrireInscription(c.uid, e164, v, { fournisseur: 'GOOGLE', email });
  return { uid: c.uid, statut: 'EN_INSCRIPTION', niveau_kyc: 1 };
}, AVEC_TURNSTILE);

/** Compte (et état de sécurité) rattaché à un numéro, ou null. */
async function compteDuNumero(e164: string) {
  const n = await telephoneRef(e164).get();
  const uid = n.data()?.uid as string | undefined;
  if (!uid) return null;
  const s = (await securiteRef(uid).get()).data() as (SecuriteDoc & EtatMotDePasse & { mdp_sel?: string; mdp_empreinte?: string; echecs_identite?: number }) | undefined;
  return { uid, s: s ?? null };
}

/** Comparaison factice : même durée de réponse, que le numéro existe ou non. */
const SEL_FACTICE = '00'.repeat(16);
const EMPREINTE_FACTICE = '00'.repeat(32);

/**
 * Connexion par numéro et mot de passe [KYC-01, SEC-01] : test anti-robot, puis vérification du mot
 * de passe ; 5 erreurs suspendent la connexion 15 minutes. Renvoie un jeton de connexion Firebase.
 */
export const clientConnexion = appel(async (req) => {
  const d = req.data ?? {};
  let e164: string;
  try {
    e164 = validerTelephone(d.telephone);
  } catch {
    throw new HttpsError('invalid-argument', 'Numéro invalide. Exemple : 06 123 45 67.');
  }
  if (typeof d.mot_de_passe !== 'string' || !d.mot_de_passe) throw new HttpsError('invalid-argument', 'Saisissez votre mot de passe.');
  await exigerHumain(req, 'connexion');
  const compte = await compteDuNumero(e164);
  if (compte && !compte.s?.mdp_empreinte) {
    throw new HttpsError('failed-precondition', 'Ce numéro est lié à un compte Google : touchez « Continuer avec Google ».');
  }
  const maintenant = Date.now();
  const attente = compte ? minutesDeBlocage(compte.s!, maintenant) : 0;
  if (attente > 0) throw new HttpsError('resource-exhausted', `Trop d’essais. Réessayez dans ${attente} minute${attente > 1 ? 's' : ''}, ou utilisez « Mot de passe oublié ».`);
  const bon = await pinCorrect(d.mot_de_passe, compte?.s?.mdp_sel ?? SEL_FACTICE, compte?.s?.mdp_empreinte ?? EMPREINTE_FACTICE);
  if (!compte) throw new HttpsError('permission-denied', MESSAGE_IDENTIFIANTS);
  if (!bon) {
    const r = await getFirestore().runTransaction(async (t) => {
      const x = ((await t.get(securiteRef(compte.uid))).data() ?? {}) as EtatMotDePasse;
      const r = apresEchec(x, maintenant);
      t.set(securiteRef(compte.uid), r.etat, { merge: true });
      return r;
    });
    await traceSecurite(compte.uid, r.etat.mdp_bloque_jusqu ? 'CONNEXION_SUSPENDUE' : 'ECHEC_MOT_DE_PASSE', null);
    if (r.etat.mdp_bloque_jusqu) await notifierSecurite(compte.uid, 'SECURITE_CONNEXION_SUSPENDUE');
    throw new HttpsError('permission-denied', r.message);
  }
  if (compte.s?.mdp_echecs || compte.s?.mdp_bloque_jusqu) await securiteRef(compte.uid).update({ mdp_echecs: 0, mdp_bloque_jusqu: null });
  await traceSecurite(compte.uid, 'CONNEXION_MOT_DE_PASSE', null);
  return { jeton: await jetonConnexion(compte.uid) };
}, AVEC_TURNSTILE);

/**
 * Mot de passe oublié [SEC-04] : test anti-robot, date de naissance et, si l'identité est vérifiée,
 * numéro de la pièce du dossier. 5 erreurs d'identité : seule l'agence peut aider (même compteur que
 * pour le code PIN). Renvoie un jeton de connexion.
 */
export const clientReinitialiserMotDePasse = appel(async (req) => {
  const d = req.data ?? {};
  const e164 = validerTelephone(d.telephone);
  const nouveau = validerMotDePasse(d.nouveau);
  await exigerHumain(req, 'mot_de_passe_oublie');
  const db = getFirestore();
  const compte = await compteDuNumero(e164);
  const inconnu = 'Ces informations ne correspondent à aucun compte.';
  if (!compte) throw new HttpsError('permission-denied', inconnu);
  if (!compte.s?.mdp_empreinte) throw new HttpsError('failed-precondition', 'Ce numéro est lié à un compte Google : touchez « Continuer avec Google ».');
  if ((compte.s.echecs_identite ?? 0) >= ECHECS_MAX) {
    throw new HttpsError('permission-denied', 'Trop d’essais. Rendez-vous dans votre agence avec votre pièce d’identité pour débloquer votre compte.');
  }
  const fiche = (await db.doc(`utilisateurs/${compte.uid}`).get()).data();
  if (!fiche) throw new HttpsError('permission-denied', inconnu);
  const identite = d.date_naissance === fiche.date_naissance && (await pieceConforme(fiche, d.numero_piece));
  if (!identite) {
    await securiteRef(compte.uid).set({ echecs_identite: FieldValue.increment(1) }, { merge: true });
    await traceSecurite(compte.uid, 'ECHEC_IDENTITE', null);
    throw new HttpsError('permission-denied', inconnu);
  }
  const { sel, empreinte } = await empreintePin(nouveau);
  await securiteRef(compte.uid).set({ mdp_sel: sel, mdp_empreinte: empreinte, mdp_echecs: 0, mdp_bloque_jusqu: null, echecs_identite: 0, maj_le: FieldValue.serverTimestamp() }, { merge: true });
  // Les sessions ouvertes ailleurs (peut-être par quelqu'un qui connaissait l'ancien mot de passe)
  // se ferment à leur prochain renouvellement.
  await getAuth().revokeRefreshTokens(compte.uid);
  await traceSecurite(compte.uid, 'MOT_DE_PASSE_REINITIALISE', null);
  await journalSecurite(compte.uid, typeof fiche.emf_id === 'string' ? fiche.emf_id : null, 'CLIENT_MOT_DE_PASSE_REINITIALISE', {});
  await notifierSecurite(compte.uid, 'SECURITE_MOT_DE_PASSE_CHANGE');
  return { jeton: await jetonConnexion(compte.uid) };
}, AVEC_TURNSTILE);

/** Changement du mot de passe, connecté, avec l'ancien. */
export const clientChangerMotDePasse = appel(async (req) => {
  const c = lireClient(req.auth);
  const nouveau = validerMotDePasse(req.data?.nouveau);
  const s = (await securiteRef(c.uid).get()).data() as { mdp_sel?: string; mdp_empreinte?: string } | undefined;
  if (!s?.mdp_empreinte || !s.mdp_sel) throw new HttpsError('failed-precondition', 'Vous vous connectez avec Google : pas de mot de passe NTÊMO à changer.');
  if (typeof req.data?.ancien !== 'string' || !(await pinCorrect(req.data.ancien, s.mdp_sel, s.mdp_empreinte))) {
    throw new HttpsError('permission-denied', 'Mot de passe actuel incorrect.');
  }
  const { sel, empreinte } = await empreintePin(nouveau);
  await securiteRef(c.uid).update({ mdp_sel: sel, mdp_empreinte: empreinte, maj_le: FieldValue.serverTimestamp() });
  const fiche = (await getFirestore().doc(`utilisateurs/${c.uid}`).get()).data();
  await traceSecurite(c.uid, 'MOT_DE_PASSE_CHANGE', null);
  await journalSecurite(c.uid, typeof fiche?.emf_id === 'string' ? fiche.emf_id : null, 'CLIENT_MOT_DE_PASSE_CHANGE', {});
  await notifierSecurite(c.uid, 'SECURITE_MOT_DE_PASSE_CHANGE');
  return { ok: true };
});

/**
 * Preuve d'identité pour une réinitialisation : si le client a une identité vérifiée (niveau 2 et
 * dossier), le numéro de sa pièce ; sinon, la date de naissance suffit (aucun argent sur le compte).
 */
async function pieceConforme(fiche: FirebaseFirestore.DocumentData, numeroPiece: unknown): Promise<boolean> {
  if (Number(fiche.niveau_kyc ?? 0) < 2 || typeof fiche.dernier_dossier_kyc !== 'string') return true;
  const dossier = (await getFirestore().doc(`dossiers_kyc/${fiche.dernier_dossier_kyc}`).get()).data();
  return memePiece(numeroPiece, dossier?.numero_piece);
}

/**
 * Dépôt du dossier de vérification d'identité (niveau 2 ou 3). Les photos sont déjà dans Storage,
 * sous kyc/{emfId}/{uid}/{dossierId}/. Le dossier arrive dans la file « à traiter » du portail EMF.
 * Pour le niveau 2, le client envoie aussi `identite` : établissement choisi, nom, prénoms, date de
 * naissance, sexe, ville, quartier, profession. La fiche est complétée avec le dossier.
 */
export const clientSoumettreKyc = appel(async (req) => {
  const c = lireClient(req.auth);
  const db = getFirestore();
  const fiche = await db.doc(`utilisateurs/${c.uid}`).get();
  if (!fiche.exists) throw new HttpsError('failed-precondition', 'Terminez d’abord votre inscription.');
  const f = fiche.data()!;
  if (['BLOQUE', 'SUSPENDU', 'CLOTURE'].includes(f.statut)) throw new HttpsError('failed-precondition', 'Votre compte ne permet pas cette demande. Contactez le support.');
  const jour = aujourdhuiBrazzaville();
  const niveauActuel = Number(f.niveau_kyc ?? 0);
  // L'identité se complète ou se corrige tant que le compte d'épargne n'est pas ouvert.
  const brut = (req.data ?? {}).identite;
  const identite = brut && typeof brut === 'object' && niveauActuel < 2 ? validerIdentite(brut as Record<string, unknown>, jour) : null;
  const emfId: string | null = identite?.emf_id ?? (typeof f.emf_id === 'string' && f.emf_id ? f.emf_id : null);
  if (!emfId || (!identite && (!f.nom || !f.ville))) {
    throw new HttpsError('invalid-argument', 'Choisissez votre établissement et complétez votre identité.');
  }
  if (identite) await exigerEmfOuvert(identite.emf_id);
  const v = validerDossierKyc(req.data ?? {}, { uid: c.uid, emfId, niveauActuel, jour });

  const enCours = await db.collection('dossiers_kyc').where('utilisateur_id', '==', c.uid).where('statut', '==', 'SOUMIS').limit(1).get();
  if (!enCours.empty) throw new HttpsError('failed-precondition', 'Un dossier est déjà en cours d’examen par votre EMF.');
  // Bucket nommé explicitement : l'émulateur des fonctions annonce par défaut l'ancien « .appspot.com ».
  const bucket = getStorage().bucket(`${process.env.GCLOUD_PROJECT}.firebasestorage.app`);
  for (const d of v.documents) {
    const [existe] = await bucket.file(d.chemin).exists();
    if (!existe) throw new HttpsError('failed-precondition', 'Une photo n’a pas été reçue. Renvoyez-la puis réessayez.');
  }

  const dossier = db.doc(`dossiers_kyc/${v.dossier_id}`);
  const verification = db.doc(`verifications_kyc/${v.dossier_id}`);
  // Contrôles faits par le téléphone au moment des photos (indicatifs : ils viennent de l'appareil).
  const controlesAppareil = nettoyerControlesAppareil((req.data ?? {}).controles_appareil);
  const journal = db.collection('journal_audit').doc();
  await db.runTransaction(async (t) => {
    const [existe, ficheActuelle] = await Promise.all([t.get(dossier), t.get(fiche.ref)]);
    if (existe.exists) throw new HttpsError('already-exists', 'Ce dossier a déjà été envoyé.');
    if (identite) {
      if (Number(ficheActuelle.data()?.niveau_kyc ?? 0) >= 2) throw new HttpsError('failed-precondition', 'Votre identité est déjà vérifiée.');
      t.update(fiche.ref, {
        ...champsIdentite(identite),
        prenoms: identite.prenoms,
        date_naissance: identite.date_naissance,
        updated_at: FieldValue.serverTimestamp(),
        updated_by: c.uid,
      });
    }
    t.create(dossier, {
      utilisateur_id: c.uid,
      emf_id: emfId,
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
    // Lisible par l'EMF seulement ; la lecture par Cloud Vision la complète (onDossierKycCree).
    t.create(verification, {
      emf_id: emfId,
      utilisateur_id: c.uid,
      controles_appareil: controlesAppareil,
      statut: 'EN_COURS',
      alertes: [],
      cree_le: FieldValue.serverTimestamp(),
    });
    journalClient(t, journal, c, emfId, 'CLIENT_KYC_SOUMIS', 'CLIENT_KYC', c.uid, {
      dossier_id: v.dossier_id,
      identite: identite ? { emf_id: identite.emf_id, nom: identite.nom, prenoms: identite.prenoms, ville: identite.ville } : null,
      niveau_demande: v.niveau_demande,
      type_piece: v.type_piece,
      documents: v.documents.map((d) => d.type),
    });
  });
  return { dossier_id: v.dossier_id, statut: 'SOUMIS' };
});

// ---------------------------------------------------------------- Automatisations KYC, double validation & LBC

/** Lit une image avec Google Cloud Vision (texte et visages). */
async function lireAvecVision(octets: Buffer, visages: boolean): Promise<ReponseVision> {
  const { access_token } = await applicationDefault().getAccessToken();
  const rep = await fetch('https://vision.googleapis.com/v1/images:annotate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      requests: [
        {
          image: { content: octets.toString('base64') },
          features: [{ type: 'DOCUMENT_TEXT_DETECTION' }, ...(visages ? [{ type: 'FACE_DETECTION', maxResults: 5 }] : [])],
          imageContext: { languageHints: ['fr', 'en'] },
        },
      ],
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const corps = (await rep.json().catch(() => ({}))) as { responses?: ReponseVision[]; error?: { code?: number; message?: string } };
  if (!rep.ok || corps.error) throw Object.assign(new Error('Cloud Vision'), { code: corps.error?.code ?? rep.status, detail: corps.error?.message });
  const r = corps.responses?.[0] ?? {};
  if (r.error) throw Object.assign(new Error('Cloud Vision'), { code: r.error.code, detail: r.error.message });
  return r;
}

/**
 * Lecture automatique des photos d'un nouveau dossier d'identité [KYC-02] : Cloud Vision lit la
 * pièce (texte, visage) et le selfie, et compare avec le numéro, le nom, les prénoms et la date de
 * naissance saisis. Le résultat (indicateurs et alertes, sans le texte lu) est montré à l'agent de
 * l'EMF dans l'examen du dossier ; il ne décide rien à sa place.
 */
export const onDossierKycCree = onDocumentCreated({ document: 'dossiers_kyc/{dossierId}', memory: '512MiB', timeoutSeconds: 120 }, async (event) => {
  const d = event.data?.data();
  if (!d || typeof d.utilisateur_id !== 'string') return;
  const db = getFirestore();
  const ref = db.doc(`verifications_kyc/${event.params.dossierId}`);
  const existante = await ref.get();
  if (existante.exists && existante.data()?.statut !== 'EN_COURS') return; // déjà faite (nouvelle livraison de l'événement)
  const base = { emf_id: d.emf_id, utilisateur_id: d.utilisateur_id, lu_le: FieldValue.serverTimestamp() };
  if (process.env.FUNCTIONS_EMULATOR === 'true') {
    await ref.set({ ...base, statut: 'INDISPONIBLE', message: 'Lecture automatique non faite dans l’émulateur.', alertes: [] }, { merge: true });
    return;
  }
  const documents = Array.isArray(d.documents) ? (d.documents as { type: string; chemin: string }[]) : [];
  const bucket = getStorage().bucket(`${process.env.GCLOUD_PROJECT}.firebasestorage.app`);
  const lire = async (type: string, visages: boolean) => {
    const doc = documents.find((x) => x.type === type);
    if (!doc) return undefined;
    const [octets] = await bucket.file(doc.chemin).download();
    return lireAvecVision(octets, visages);
  };
  try {
    const [recto, verso, selfie, fiche] = await Promise.all([
      lire('PIECE_RECTO', true),
      lire('PIECE_VERSO', false),
      lire('SELFIE', true),
      db.doc(`utilisateurs/${d.utilisateur_id}`).get(),
    ]);
    const f = fiche.data() ?? {};
    const s = syntheseVerification({
      typePiece: String(d.type_piece ?? ''),
      numero: String(d.numero_piece ?? ''),
      nom: typeof f.nom === 'string' ? f.nom : null,
      prenoms: typeof f.prenoms === 'string' ? f.prenoms : null,
      naissance: typeof f.date_naissance === 'string' ? f.date_naissance : null,
      delivrance: typeof d.date_delivrance === 'string' ? d.date_delivrance : null,
      expiration: typeof d.date_expiration === 'string' ? d.date_expiration : null,
      recto,
      verso,
      selfie,
      appareil: existante.data()?.controles_appareil,
    });
    await ref.set({ ...base, ...s }, { merge: true });
  } catch (e) {
    const x = e as { code?: number; detail?: string };
    console.error('Lecture automatique du dossier échouée', event.params.dossierId, x.code, x.detail);
    await ref.set({ ...base, statut: x.code ? 'INDISPONIBLE' : 'ERREUR', message: messageIndisponible(x.code, x.detail), alertes: [] }, { merge: true });
  }
});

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
  const connecte = lireClient(req.auth);
  const snap = await getFirestore().doc(`utilisateurs/${connecte.uid}`).get();
  if (!snap.exists) throw new HttpsError('failed-precondition', 'Terminez d’abord votre inscription.');
  const fiche = snap.data()!;
  // Le numéro vient de la fiche (confirmé par l'EMF avant l'ouverture du compte), pas du jeton.
  const c: ClientConnecte = { ...connecte, telephone: typeof fiche.telephone === 'string' ? telephoneE164(fiche.telephone) : '' };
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
  if (!a.compte) return { ...base, liste_coffres: [], coffres_rejoints: [], conditions_coffres: null };
  const pool = await registre();
  const maintenant = new Date();
  // Déblocages anticipés dont le délai est écoulé : exécutés avant de lire les soldes.
  await executerDeblocagesEchus(pool, { maintenant, emfId: a.emfId, uid: a.c.uid });
  // Versements programmés arrivés à échéance (s'ils ne sont pas déjà partis cette nuit) [COF-02].
  const versements = await executerVersementsDus(a.c.uid);
  // Intérêts des coffres bloqués dont une période est terminée [COF-06].
  await notifierInterets(await executerInteretsDus(pool, { aujourdhui: dateBrazzaville(maintenant), emfId: a.emfId, uid: a.c.uid }));
  const [listeCoffres, conditionsCoffres, rejoints] = await Promise.all([
    coffresDuClient(pool, a.emfId, a.c.uid),
    conditionsCoffresClient(a.emfId),
    coffresRejoints(pool, a.emfId, a.c.uid),
  ]);
  const aujourdhui = dateBrazzaville(maintenant);
  const details = await Promise.all(listeCoffres.map((k) => detailsCoffre(pool, k, aujourdhui)));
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
    liste_coffres: listeCoffres.map((k, i) => ({ ...coffrePourClient(k, aujourdhui, versements.get(k.id) ?? null), ...details[i] })),
    coffres_rejoints: await Promise.all(rejoints.map((k) => coffreRejointPourClient(k, aujourdhui, versements.get(k.id) ?? null))),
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

// ---------------------------------------------------------------- Relevé de compte [CPT-08]

/** Le relevé téléchargeable est-il inclus dans l'offre du client ? (Tous les clients sont à l'offre Gratuit.) */
async function releveOuvert(): Promise<boolean> {
  const offre = await getFirestore().collection('offres').where('code', '==', 'GRATUIT').limit(1).get();
  return releveInclus(offre.docs[0]?.data().droits);
}

/** Mois dont le client peut télécharger le relevé, et si son offre le permet. */
export const clientRelevesDisponibles = appel(async (req) => {
  const a = await lireClientActif(req);
  if (!a.compte) return { inclus: false, compte_ouvert: false, periodes: [] };
  const ouvertLe = (a.compte as Compte & { ouvert_le?: Date }).ouvert_le ?? new Date();
  return { inclus: await releveOuvert(), compte_ouvert: true, periodes: periodesDisponibles(new Date(ouvertLe), new Date()) };
});

class ReleveTropLong extends Error {}

/**
 * Établit le relevé d'un mois : établissement, titulaire, solde d'ouverture, écritures du compte
 * d'épargne, totaux, solde de clôture, et le résumé des coffres (intérêts compris). Le mois en cours
 * est arrêté à l'instant de la demande.
 */
async function etablirReleveClient(p: { emfId: string; compte: Compte; fiche: FirebaseFirestore.DocumentData; periode: string; maintenant: Date }) {
  const { emfId, compte, fiche, periode, maintenant } = p;
  const { debut, fin } = bornesMois(periode);
  const arrete = fin < maintenant ? fin : maintenant;
  const pool = await registre();
  const [avant, lignes, emf, mouvementsCoffres] = await Promise.all([
    pool.query<{ solde_apres: string }>(
      `SELECT solde_apres FROM ecritures WHERE compte_id = $1 AND cree_le < $2 ORDER BY id DESC LIMIT 1`,
      [compte.id, debut],
    ),
    pool.query<{ cree_le: Date; type: string; sens: 'DEBIT' | 'CREDIT'; montant: string; solde_apres: string; operation_id: string; coffre: string | null }>(
      `SELECT e.cree_le, o.type, e.sens, e.montant, e.solde_apres, e.operation_id, k.nom AS coffre
         FROM ecritures e
         JOIN operations o ON o.id = e.operation_id
         LEFT JOIN coffres k ON o.contexte_type = 'COFFRE' AND k.id::text = o.contexte_id
        WHERE e.compte_id = $1 AND e.cree_le >= $2 AND e.cree_le < $3
        ORDER BY e.id
        LIMIT $4`,
      [compte.id, debut, arrete, LIGNES_MAX + 1],
    ),
    getFirestore().doc(`emf/${emfId}`).get(),
    // Coffres du client : soldes d'ouverture et de clôture, versements, retraits et intérêts du mois.
    mouvementsCoffresPeriode(pool, { emfId, uid: compte.titulaire_id, debut, fin: arrete }),
  ]);
  if (lignes.rows.length > LIGNES_MAX) throw new ReleveTropLong();
  const ecritures: EcritureReleve[] = lignes.rows.map((l) => ({
    date: l.cree_le, type: l.type, sens: l.sens, montant: Number(l.montant), solde_apres: Number(l.solde_apres), operation_id: l.operation_id, coffre: l.coffre,
  }));
  const calcul = construireReleve(Number(avant.rows[0]?.solde_apres ?? 0), ecritures);
  const coffres = coffresDuReleve(
    mouvementsCoffres,
    arrete,
  );
  const e = emf.data() ?? {};
  const numeroCompte = (fiche.compte_epargne?.numero as string | undefined) ?? compte.id.slice(0, 8).toUpperCase();
  const champ = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  return {
    numero: numeroReleve(numeroCompte, periode),
    periode,
    du: debut.toISOString(),
    au: arrete.toISOString(),
    mois_en_cours: arrete < fin,
    edite_le: maintenant.toISOString(),
    etablissement: {
      sigle: champ(e.sigle) ?? emfId,
      raison_sociale: champ(e.raison_sociale),
      agrement: champ(e.numero_agrement_cobac),
      adresse: champ(e.adresse),
      ville: champ(e.ville),
    },
    titulaire: {
      nom: [champ(fiche.prenoms), champ(fiche.nom)?.toUpperCase()].filter(Boolean).join(' '),
      telephone: champ(fiche.telephone),
      ville: champ(fiche.ville),
      quartier: champ(fiche.quartier),
    },
    compte: { numero: numeroCompte, statut: compte.statut },
    ...calcul,
    coffres,
  };
}

type Releve = Awaited<ReturnType<typeof etablirReleveClient>>;

const copieReleveRef = (compteId: string, periode: string) => getFirestore().doc(`releves_compte/${idCopieReleve(compteId, periode)}`);

/**
 * Relevé d'un mois terminé, tel qu'il a été établi la première fois (copie gardée dans
 * releves_compte, lisible par le serveur seulement) : le client le retrouve à l'identique, même si
 * le nom de l'établissement ou ses propres coordonnées ont changé depuis. La copie est créée à la
 * première demande ou par l'envoi mensuel. Le mois en cours n'est jamais gardé.
 */
async function releveGarde(p: Parameters<typeof etablirReleveClient>[0]): Promise<{ releve: Releve; nouveau: boolean }> {
  if (!moisTermine(p.periode, p.maintenant)) return { releve: await etablirReleveClient(p), nouveau: false };
  const ref = copieReleveRef(p.compte.id, p.periode);
  const copie = await ref.get();
  if (copie.exists) return { releve: copie.data()!.releve as Releve, nouveau: false };
  const releve = await etablirReleveClient(p);
  const contenu = JSON.stringify(releve);
  try {
    await ref.create({
      utilisateur_id: p.compte.titulaire_id,
      emf_id: p.emfId,
      compte_id: p.compte.id,
      periode: p.periode,
      releve,
      empreinte: createHash('sha256').update(contenu).digest('hex'),
      genere_le: FieldValue.serverTimestamp(),
    });
    return { releve, nouveau: true };
  } catch (e) {
    // Établi au même instant par l'envoi mensuel : on rend la copie déjà gardée.
    if ((e as { code?: number }).code === 6) return { releve: (await ref.get()).data()!.releve as Releve, nouveau: false };
    throw e;
  }
}

/**
 * Relevé d'un mois demandé par le client. L'application le met en page en PDF sans rien recalculer.
 */
export const clientReleve = appel(async (req) => {
  const a = await lireClientActif(req);
  const periode = lirePeriode(req.data?.periode);
  if (!periode) throw new HttpsError('invalid-argument', 'Mois invalide.');
  if (!a.compte) throw new HttpsError('failed-precondition', 'Votre compte d’épargne sera ouvert dès que votre établissement aura vérifié votre identité.');
  if (!(await releveOuvert())) throw new HttpsError('permission-denied', 'Le relevé téléchargeable n’est pas inclus dans votre offre.');
  const maintenant = new Date();
  const ouvertLe = new Date((a.compte as Compte & { ouvert_le?: Date }).ouvert_le ?? maintenant);
  if (!periodesDisponibles(ouvertLe, maintenant).includes(periode)) throw new HttpsError('invalid-argument', 'Ce mois n’est pas disponible.');
  try {
    return (await releveGarde({ emfId: a.emfId, compte: a.compte, fiche: a.fiche, periode, maintenant })).releve;
  } catch (e) {
    if (e instanceof ReleveTropLong) throw new HttpsError('resource-exhausted', 'Ce relevé est trop long pour être produit ici. Demandez-le à votre agence.');
    console.error('Relevé incohérent', a.compte.id, periode, e);
    throw new HttpsError('internal', 'Le relevé n’a pas pu être établi. Réessayez plus tard ou contactez le support.');
  }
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
  await exigerPin(a, req.data);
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
  return {
    ...parametresDeblocage(emf.data()?.parametres),
    limite: limiteCoffres(offre.docs[0]?.data().droits),
    // Taux annuel proposé aux nouveaux coffres bloqués [COF-06] ; 0 si l'EMF ne rémunère pas.
    taux_remuneration: tauxRemuneration(emf.data()?.parametres),
    participants_max: PARTICIPANTS_MAX,
  };
}

/** Nom montré aux autres personnes d'un coffre partagé : prénom et initiale du nom. */
function nomCourt(f: FirebaseFirestore.DocumentData): string {
  const prenom = String(f.prenoms ?? '').trim().split(/\s+/)[0] ?? '';
  const nom = String(f.nom ?? '').trim();
  return [prenom, nom ? `${nom[0].toUpperCase()}.` : ''].filter(Boolean).join(' ') || 'Un client';
}

async function nomCourtDe(uid: string): Promise<string> {
  const f = (await getFirestore().doc(`utilisateurs/${uid}`).get()).data();
  return f ? nomCourt(f) : 'Un client';
}

/** Partage et intérêts d'un coffre, vus par son propriétaire [COF-05, COF-06]. */
async function detailsCoffre(pool: Pool, k: Coffre, aujourdhui: string) {
  const [participants, interets, verse] = await Promise.all([participantsDuCoffre(pool, k.id), interetsDuCoffre(pool, k, aujourdhui), verseParProprietaire(pool, k)]);
  return {
    role: 'PROPRIETAIRE' as const,
    taux: k.taux_remuneration,
    interets,
    partage: k.code_partage || participants.length
      ? {
          code: k.code_partage,
          moi_verse: verse,
          participants: participants.map((x) => ({ uid: x.utilisateur_id, nom: x.nom, verse: x.verse, depuis: x.rejoint_le.toISOString() })),
        }
      : null,
  };
}

/** Coffre partagé dont le client est participant : ce qu'il peut voir (ni code, ni détail des autres). */
async function coffreRejointPourClient(k: Awaited<ReturnType<typeof coffresRejoints>>[number], aujourdhui: string, versement: VersementProgramme | null = null) {
  return {
    ...coffrePourClient({ ...k, demande: null }, aujourdhui, versement),
    role: 'PARTICIPANT' as const,
    taux: k.taux_remuneration,
    interets: null,
    proprietaire: await nomCourtDe(k.utilisateur_id),
    participants: k.participants,
    moi_verse: k.verse,
  };
}

/** Prévient les propriétaires des intérêts versés (une notification par coffre et par période). */
async function notifierInterets(verses: InteretsVerses[]): Promise<void> {
  for (const v of verses) {
    await notifier(v.utilisateur_id, notificationCoffre('COFFRE_INTERETS_VERSES', { coffreId: v.coffre_id, coffre: v.nom }), `COFFRE_INTERETS_VERSES-${v.coffre_id}-${v.periode.debut}`);
  }
}

function coffrePourClient(k: CoffreAvecDemande, aujourdhui: string, versement: VersementProgramme | null = null) {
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
    versement: vueVersement(versement),
  };
}

export const clientCreerCoffre = appel(async (req) => {
  const maintenant = new Date();
  const v = validerNouveauCoffre(req.data ?? {}, dateBrazzaville(maintenant));
  const a = await lireClientActif(req);
  const compte = exigerCompteUtilisable(a);
  const { limite, taux_remuneration } = await conditionsCoffresClient(a.emfId);
  const { coffre, deja } = await creerCoffre(await registre(), {
    ...v,
    taux: taux_remuneration,
    reference: `cof-${a.c.uid}-${v.reference}`,
    emfId: a.emfId,
    uid: a.c.uid,
    compteEpargneId: compte.id,
    limite,
  });
  if (!deja) {
    await journalArgent(a, 'CLIENT_COFFRE_CREE', coffre.id, { nom: v.nom, categorie: v.categorie, objectif: v.objectif, date_cible: v.date_cible, bloque: v.bloque, taux: coffre.taux_remuneration }, 'COFFRE');
  }
  return coffrePourClient({ ...coffre, demande: null }, dateBrazzaville(maintenant));
});

export const clientAlimenterCoffre = appel(async (req) => {
  const reference = exigerReference(req.data?.reference);
  const montant = exigerMontant(req.data?.montant);
  const coffreId = exigerCoffreId(req.data?.coffre_id);
  const a = await lireClientActif(req);
  const compte = exigerCompteUtilisable(a);
  const pool = await registre();
  // Verser dans le coffre d'un proche : l'argent ne revient plus au client, code PIN exigé comme pour
  // une contribution à une collecte [COF-05]. Dans son propre coffre, rien ne quitte le client.
  if (!(await coffresDuClient(pool, a.emfId, a.c.uid)).some((k) => k.id === coffreId)) await exigerPin(a, req.data);
  const { operation, deja, role, coffre } = await alimenterCoffreClient(pool, {
    reference: `cofa-${a.c.uid}-${reference}`,
    emfId: a.emfId,
    uid: a.c.uid,
    compteEpargneId: compte.id,
    coffreId,
    montant,
  });
  if (!deja) {
    await journalArgent(a, 'CLIENT_COFFRE_ALIMENTE', operation.id, { coffre_id: coffreId, montant, role });
    // Coffre partagé : le propriétaire est prévenu (sans le montant) [COF-05].
    if (role === 'PARTICIPANT') {
      await notifier(coffre.utilisateur_id, notificationCoffre('COFFRE_PARTICIPANT_VERSE', { coffreId, coffre: coffre.nom, qui: nomCourt(a.fiche) }), `COFFRE_PARTICIPANT_VERSE-${operation.id}`);
    }
  }
  return { operation_id: operation.id, statut: statutClient(operation.statut) };
});

export const clientRetirerCoffre = appel(async (req) => {
  const reference = exigerReference(req.data?.reference);
  const montant = exigerMontant(req.data?.montant);
  const coffreId = exigerCoffreId(req.data?.coffre_id);
  const a = await lireClientActif(req);
  exigerCompteUtilisable(a);
  await exigerPin(a, req.data);
  const maintenant = new Date();
  const conditions = await conditionsCoffresClient(a.emfId);
  // Les intérêts d'une période terminée arrivent dans le coffre avant le retrait [COF-06].
  await notifierInterets(await executerInteretsDus(await registre(), { aujourdhui: dateBrazzaville(maintenant), emfId: a.emfId, uid: a.c.uid }));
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
  const pool = await registre();
  // Des intérêts encore dus arrivent dans le coffre : il faudra alors le vider avant de le clôturer.
  await notifierInterets(await executerInteretsDus(pool, { aujourdhui: aujourdhuiBrazzaville(), emfId: a.emfId, uid: a.c.uid }));
  const nom = (await coffresDuClient(pool, a.emfId, a.c.uid)).find((k) => k.id === coffreId)?.nom ?? '';
  const { participants } = await cloturerCoffre(pool, { emfId: a.emfId, uid: a.c.uid, coffreId });
  // Un coffre clôturé ne reçoit plus de versement programmé, ni du propriétaire ni des participants.
  await versementRef(coffreId).delete();
  await arreterVersementsParticipants(coffreId);
  await journalArgent(a, 'CLIENT_COFFRE_CLOTURE', coffreId, participants.length ? { participants_retires: participants.length } : null, 'COFFRE');
  for (const uid of participants) {
    await notifier(uid, notificationCoffre('COFFRE_PARTAGE_FERME', { coffreId, coffre: nom, qui: nomCourt(a.fiche) }), `COFFRE_PARTAGE_FERME-${coffreId}-${uid}`);
  }
  return { statut: 'CLOTURE' };
});

// ---------------------------------------------------------------- Coffres partagés [COF-05]
// Le propriétaire partage son coffre avec un code ; les participants (clients du même EMF) y versent
// depuis leur propre épargne. L'argent versé appartient au propriétaire : lui seul retire ou clôture.

/** Ouvre le partage (ou renouvelle le code) d'un coffre du client. */
export const clientPartagerCoffre = appel(async (req) => {
  const coffreId = exigerCoffreId(req.data?.coffre_id);
  const renouveler = req.data?.renouveler === true;
  const a = await lireClientActif(req);
  exigerCompteUtilisable(a);
  const pool = await registre();
  // Un code est unique : on en tire un autre en cas de collision (rarissime).
  for (let i = 0; ; i++) {
    try {
      const r = await partagerCoffre(pool, { emfId: a.emfId, uid: a.c.uid, coffreId, code: nouveauCode(), renouveler });
      if (!r.deja) await journalArgent(a, renouveler ? 'CLIENT_COFFRE_CODE_RENOUVELE' : 'CLIENT_COFFRE_PARTAGE', coffreId, null, 'COFFRE');
      return { code: r.code };
    } catch (e) {
      if (i < 4 && e instanceof ErreurRegistre && e.code === 'CONFLIT_IDEMPOTENCE') continue;
      throw e;
    }
  }
});

/** Arrête le partage : le code ne marche plus et les participants sont retirés (et prévenus). */
export const clientArreterPartageCoffre = appel(async (req) => {
  const coffreId = exigerCoffreId(req.data?.coffre_id);
  const a = await lireClientActif(req);
  exigerCompteUtilisable(a);
  const pool = await registre();
  const k = (await coffresDuClient(pool, a.emfId, a.c.uid)).find((x) => x.id === coffreId);
  if (!k) throw new HttpsError('not-found', 'Ce coffre est introuvable.');
  const { participants } = await arreterPartage(pool, { emfId: a.emfId, uid: a.c.uid, coffreId });
  await arreterVersementsParticipants(coffreId);
  await journalArgent(a, 'CLIENT_COFFRE_PARTAGE_ARRETE', coffreId, { participants_retires: participants.length }, 'COFFRE');
  for (const uid of participants) {
    await notifier(uid, notificationCoffre('COFFRE_PARTAGE_FERME', { coffreId, coffre: k.nom, qui: nomCourt(a.fiche) }), `COFFRE_PARTAGE_FERME-${coffreId}-${uid}-${Date.now()}`);
  }
  return { partage: false };
});

/** Aperçu d'un coffre partagé avant de le rejoindre (ni le solde, ni les participants). */
export const clientApercuCoffrePartage = appel(async (req) => {
  const code = normaliserCode(req.data?.code);
  const a = await lireClientActif(req);
  const r = await coffreParCode(await registre(), a.emfId, code);
  if (!r) throw new HttpsError('not-found', 'Aucun coffre partagé avec ce code dans votre établissement.');
  const k = r.coffre;
  return {
    id: k.id,
    nom: k.nom,
    categorie: k.categorie,
    objectif: k.montant_objectif,
    date_cible: k.date_cible,
    bloque: k.est_bloque,
    proprietaire: await nomCourtDe(k.utilisateur_id),
    participants: r.participants,
    places: Math.max(0, PARTICIPANTS_MAX - r.participants),
    le_mien: k.utilisateur_id === a.c.uid,
  };
});

/** Rejoint un coffre partagé avec son code ; le propriétaire est prévenu. */
export const clientRejoindreCoffre = appel(async (req) => {
  const code = normaliserCode(req.data?.code);
  const a = await lireClientActif(req);
  exigerCompteUtilisable(a);
  const { coffre, deja } = await rejoindreCoffre(await registre(), {
    emfId: a.emfId,
    uid: a.c.uid,
    code,
    nom: nomCourt(a.fiche),
    max: PARTICIPANTS_MAX,
    maxRejoints: COFFRES_REJOINTS_MAX,
  });
  if (!deja) {
    await journalArgent(a, 'CLIENT_COFFRE_REJOINT', coffre.id, null, 'COFFRE');
    await notifier(coffre.utilisateur_id, notificationCoffre('COFFRE_PARTICIPANT_ARRIVE', { coffreId: coffre.id, coffre: coffre.nom, qui: nomCourt(a.fiche) }));
  }
  return { coffre_id: coffre.id };
});

/** Quitte un coffre partagé ; ce que le client y a versé y reste. */
export const clientQuitterCoffre = appel(async (req) => {
  const coffreId = exigerCoffreId(req.data?.coffre_id);
  const a = await lireClientActif(req);
  const { coffre } = await retirerParticipant(await registre(), { emfId: a.emfId, uid: a.c.uid, coffreId, participantUid: a.c.uid });
  await arreterVersementsParticipants(coffreId, a.c.uid);
  await journalArgent(a, 'CLIENT_COFFRE_QUITTE', coffreId, null, 'COFFRE');
  await notifier(coffre.utilisateur_id, notificationCoffre('COFFRE_PARTICIPANT_PARTI', { coffreId, coffre: coffre.nom, qui: nomCourt(a.fiche) }));
  return { quitte: true };
});

/** Le propriétaire retire un participant de son coffre ; la personne est prévenue. */
export const clientRetirerParticipantCoffre = appel(async (req) => {
  const coffreId = exigerCoffreId(req.data?.coffre_id);
  const participant = req.data?.participant_uid;
  if (typeof participant !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(participant)) throw new HttpsError('invalid-argument', 'Participant manquant.');
  const a = await lireClientActif(req);
  exigerCompteUtilisable(a);
  const pool = await registre();
  if (!(await coffresDuClient(pool, a.emfId, a.c.uid)).some((k) => k.id === coffreId)) throw new HttpsError('not-found', 'Ce coffre est introuvable.');
  const { coffre } = await retirerParticipant(pool, { emfId: a.emfId, uid: a.c.uid, coffreId, participantUid: participant });
  await arreterVersementsParticipants(coffreId, participant);
  await journalArgent(a, 'CLIENT_COFFRE_PARTICIPANT_RETIRE', coffreId, { participant }, 'COFFRE');
  await notifier(participant, notificationCoffre('COFFRE_PARTAGE_RETIRE', { coffreId, coffre: coffre.nom, qui: nomCourt(a.fiche) }));
  return { retire: true };
});

// ---------------------------------------------------------------- Versements programmés vers un coffre [COF-02]
// versements_programmes/{coffreId} : lisible par le serveur seulement (règle par défaut). Le client
// l'active avec son code PIN, comme un ordre de virement permanent de son épargne vers son coffre.

type VersementEnBase = VersementProgramme & { compte_epargne_id: string; coffre_nom: string };

const versementRef = (coffreId: string) => getFirestore().doc(`versements_programmes/${coffreId}`);

/** Programme (ou modifie, ou réactive) le versement d'un coffre. */
export const clientProgrammerVersement = appel(async (req) => {
  const coffreId = exigerCoffreId(req.data?.coffre_id);
  let p;
  try {
    p = validerProgrammation(req.data ?? {});
  } catch (e) {
    if (e instanceof ProgrammationInvalide) throw new HttpsError('invalid-argument', e.message);
    throw e;
  }
  const a = await lireClientActif(req);
  const compte = exigerCompteUtilisable(a);
  const pool = await registre();
  // Son propre coffre, ou le coffre partagé d'un proche auquel le client participe [COF-05].
  const mien = (await coffresDuClient(pool, a.emfId, a.c.uid)).find((x) => x.id === coffreId && x.statut === 'ACTIF');
  const k = mien ?? (await coffresRejoints(pool, a.emfId, a.c.uid)).find((x) => x.id === coffreId);
  if (!k) throw new HttpsError('not-found', 'Ce coffre est introuvable.');
  const participant = !mien;
  await exigerPin(a, req.data);
  const v: VersementEnBase = {
    ...p,
    emf_id: a.emfId,
    uid: a.c.uid,
    coffre_id: coffreId,
    compte_epargne_id: compte.id,
    coffre_nom: k.nom,
    actif: true,
    prochaine_date: prochaineDate(p, aujourdhuiBrazzaville()),
    derniere_date: null,
    dernier_resultat: null,
    echecs_consecutifs: 0,
    suspendu_motif: null,
    participant,
  };
  const ref = versementRef(idVersement(coffreId, a.c.uid, participant));
  const avant = (await ref.get()).data() as VersementEnBase | undefined;
  await ref.set({ ...v, derniere_date: avant?.derniere_date ?? null, maj_le: FieldValue.serverTimestamp() });
  await journalArgent(a, 'CLIENT_COFFRE_VERSEMENT_PROGRAMME', coffreId, participant ? { ...p, participant: true } : p, 'COFFRE');
  return vueVersement(v);
});

/** Arrête le versement programmé d'un coffre (sans code PIN : rien ne sort de l'épargne). */
export const clientArreterVersement = appel(async (req) => {
  const coffreId = exigerCoffreId(req.data?.coffre_id);
  const a = await lireClientActif(req);
  // La programmation du client : la sienne s'il est propriétaire, sinon celle de participant.
  let ref = versementRef(idVersement(coffreId, a.c.uid, false));
  let v = (await ref.get()).data() as VersementEnBase | undefined;
  if (!v || v.uid !== a.c.uid) {
    ref = versementRef(idVersement(coffreId, a.c.uid, true));
    v = (await ref.get()).data() as VersementEnBase | undefined;
  }
  if (!v || v.uid !== a.c.uid) return { arrete: true };
  await ref.delete();
  await journalArgent(a, 'CLIENT_COFFRE_VERSEMENT_ARRETE', coffreId, null, 'COFFRE');
  return { arrete: true };
});

/**
 * Arrête les versements programmés de participants vers un coffre : d'un seul (départ, retrait) ou
 * de tous (fin du partage, clôture). Rien ne part plus vers un coffre dont on ne fait plus partie.
 */
async function arreterVersementsParticipants(coffreId: string, uid?: string): Promise<void> {
  if (uid) {
    await versementRef(idVersement(coffreId, uid, true)).delete();
    return;
  }
  const snap = await getFirestore().collection('versements_programmes').where('coffre_id', '==', coffreId).get();
  await Promise.all(snap.docs.filter((d) => (d.data() as VersementEnBase).participant === true).map((d) => d.ref.delete()));
}

/**
 * La veille d'un versement programmé, prévient le client si son épargne ne le couvre pas encore
 * (une seule fois par échéance), pour qu'il ait le temps de déposer.
 */
async function prevenirVersementsDeDemain(): Promise<number> {
  const aujourdhui = aujourdhuiBrazzaville();
  const snap = await getFirestore().collection('versements_programmes').where('prochaine_date', '==', lendemain(aujourdhui)).get();
  const pool = await registre();
  let n = 0;
  for (const d of snap.docs) {
    const v = d.data() as VersementEnBase;
    try {
      const compte = await lireCompte(pool, v.compte_epargne_id);
      if (!aPrevenirLaVeille(v, aujourdhui, Number(compte.solde))) continue;
      await notifier(v.uid, notificationCoffre('COFFRE_VERSEMENT_DEMAIN', { coffreId: v.coffre_id, coffre: v.coffre_nom }), `COFFRE_VERSEMENT_DEMAIN-${d.id}-${v.prochaine_date}`);
      n++;
    } catch (e) {
      console.error('Rappel de versement programmé non envoyé', d.id, e);
    }
  }
  return n;
}

/** Un versement arrivé à échéance : le virement (idempotent par sa référence), puis la date suivante. */
async function executerVersement(id: string, v: VersementEnBase, aujourdhui: string): Promise<VersementEnBase> {
  const date = v.prochaine_date;
  let resultat: ResultatVersement;
  let operationId: string | null = null;
  const fiche = (await getFirestore().doc(`utilisateurs/${v.uid}`).get()).data();
  if (!fiche || ['BLOQUE', 'SUSPENDU', 'CLOTURE'].includes(fiche.statut) || Number(fiche.niveau_kyc ?? 0) < 2) {
    resultat = 'COMPTE_INDISPONIBLE';
  } else {
    try {
      const r = await alimenterCoffreClient(await registre(), {
        reference: referenceVersementDe(v, date),
        emfId: v.emf_id,
        uid: v.uid,
        compteEpargneId: v.compte_epargne_id,
        coffreId: v.coffre_id,
        montant: v.montant,
      });
      resultat = 'EFFECTUE';
      operationId = r.operation.id;
    } catch (e) {
      if (!(e instanceof ErreurRegistre)) throw e;
      resultat = e.code === 'SOLDE_INSUFFISANT' ? 'SOLDE_INSUFFISANT' : 'COMPTE_INDISPONIBLE';
    }
  }
  const ref = versementRef(id);
  // Une seule suite par échéance, même si la nuit et l'ouverture de l'application se croisent.
  const apres = await getFirestore().runTransaction(async (tx) => {
    const x = (await tx.get(ref)).data() as VersementEnBase | undefined;
    if (!x || !x.actif || x.prochaine_date !== date) return null;
    const maj = apresTentative(x, resultat, aujourdhui);
    tx.update(ref, { ...maj, maj_le: FieldValue.serverTimestamp() });
    return { ...x, ...maj };
  });
  if (!apres) return ((await ref.get()).data() as VersementEnBase | undefined) ?? v;
  const donnees = { coffreId: v.coffre_id, coffre: v.coffre_nom, soldeInsuffisant: resultat === 'SOLDE_INSUFFISANT' };
  const type = resultat === 'EFFECTUE' ? 'COFFRE_VERSEMENT_EFFECTUE' : apres.actif ? 'COFFRE_VERSEMENT_ECHEC' : 'COFFRE_VERSEMENT_SUSPENDU';
  await notifier(v.uid, notificationCoffre(type, donnees), `${type}-${v.coffre_id}-${date}`);
  await getFirestore().collection('journal_audit').add({
    horodatage: FieldValue.serverTimestamp(),
    acteur_type: 'SYSTEME',
    acteur_id: 'versement-programme',
    action: resultat === 'EFFECTUE' ? 'COFFRE_VERSEMENT_EFFECTUE' : 'COFFRE_VERSEMENT_ECHEC',
    objet_type: resultat === 'EFFECTUE' ? 'OPERATION' : 'COFFRE',
    objet_id: operationId ?? v.coffre_id,
    valeur_avant: null,
    valeur_apres: { coffre_id: v.coffre_id, montant: v.montant, echeance: date, resultat, suspendu: !apres.actif },
    emf_id: v.emf_id,
  });
  return apres;
}

/**
 * Exécute les versements arrivés à échéance : ceux d'un client (à l'ouverture de l'application) ou
 * tous (la nuit). Renvoie les versements du client, par coffre, tels qu'ils sont après exécution.
 */
async function executerVersementsDus(uid?: string): Promise<Map<string, VersementEnBase>> {
  const aujourdhui = aujourdhuiBrazzaville();
  const col = getFirestore().collection('versements_programmes');
  // Un seul critère par requête : pas d'index composé à créer.
  const snap = await (uid ? col.where('uid', '==', uid) : col.where('prochaine_date', '<=', aujourdhui)).get();
  const resultat = new Map<string, VersementEnBase>();
  for (const d of snap.docs) {
    let v = d.data() as VersementEnBase;
    if (estDu(v, aujourdhui)) {
      try {
        v = await executerVersement(d.id, v, aujourdhui);
      } catch (e) {
        console.error('Versement programmé non exécuté', d.id, e);
      }
    }
    resultat.set(v.coffre_id, v);
  }
  return resultat;
}

// ---------------------------------------------------------------- Sécurité du compte client
// [SEC-01..06, CPT-03, SFD-09] Après sa première connexion, le client choisit un code PIN (4 ou 6 chiffres).
// L'application le demande à chaque ouverture et après une période d'inactivité (ou l'empreinte /
// le visage, si le client l'a activé sur cet appareil), et pour chaque opération qui fait sortir de
// l'argent. Tout est vérifié ici : securite_clients/{uid} (empreinte du PIN, compteur d'échecs,
// blocage) et ses sous-collections appareils et connexions ne sont lisibles que par le serveur.

const securiteRef = (uid: string) => getFirestore().doc(`securite_clients/${uid}`);
const appareilRef = (uid: string, id: string) => getFirestore().doc(`securite_clients/${uid}/appareils/${id}`);

interface SecuriteDoc {
  pin_sel: string | null;
  pin_empreinte: string | null;
  pin_longueur: number | null;
  echecs: number;
  bloque_le: Timestamp | null;
}

/** Trace une connexion ou un événement de sécurité, visible par le client [SEC-06]. */
async function traceSecurite(uid: string, type: string, appareil: { id: string; nom?: string | null } | null, detail: string | null = null) {
  await securiteRef(uid).collection('connexions').add({
    type,
    appareil_id: appareil?.id ?? null,
    appareil_nom: appareil?.nom ?? null,
    detail,
    date: FieldValue.serverTimestamp(),
  });
}

/** Journal d'audit d'un événement de sécurité du client (hors transaction). */
async function journalSecurite(uid: string, emfId: string | null, action: string, apres: unknown) {
  await getFirestore().collection('journal_audit').add({
    horodatage: FieldValue.serverTimestamp(),
    acteur_type: 'CLIENT',
    acteur_id: uid,
    action,
    objet_type: 'SECURITE_CLIENT',
    objet_id: uid,
    valeur_avant: null,
    valeur_apres: apres,
    emf_id: emfId,
  });
}

/** Le client s'est-il connecté (mot de passe ou Google) il y a moins de 10 minutes ? */
const connexionRecente = (auth: CallableRequest['auth']) => {
  const t = Number(auth?.token.auth_time ?? 0);
  return t > 0 && Date.now() / 1000 - t < FRAICHEUR_CONNEXION_SECONDES;
};

/** Appareil connu et non déconnecté à distance. */
async function exigerAppareil(uid: string, appareilId: string) {
  const d = await appareilRef(uid, appareilId).get();
  if (!d.exists) throw new HttpsError('failed-precondition', 'Appareil non reconnu : reconnectez-vous.');
  if (d.data()!.revoque_le) throw new HttpsError('unauthenticated', 'Cet appareil a été déconnecté. Reconnectez-vous.', { raison: 'APPAREIL_DECONNECTE' });
  return d;
}

/**
 * Vérifie le PIN (ou la clé biométrique de l'appareil) et tient le compteur d'échecs : au 5e échec,
 * le compte est bloqué. Lève une erreur claire sinon.
 */
async function verifierPin(uid: string, emfId: string | null, appareilId: string, preuve: { pin?: string; cle?: unknown }): Promise<void> {
  const appareil = await exigerAppareil(uid, appareilId);
  const ref = securiteRef(uid);
  const s = (await ref.get()).data() as SecuriteDoc | undefined;
  if (!s?.pin_empreinte || !s.pin_sel) throw new HttpsError('failed-precondition', 'Choisissez d’abord votre code PIN.');
  if (s.bloque_le) throw new HttpsError('permission-denied', 'Votre compte est bloqué après plusieurs codes PIN erronés. Reconnectez-vous pour choisir un nouveau code.', { raison: 'PIN_BLOQUE' });
  const bon = preuve.pin !== undefined ? await pinCorrect(preuve.pin, s.pin_sel, s.pin_empreinte) : cleCorrecte(preuve.cle, appareil.data()!.biometrie_hachage);
  if (bon) {
    if (s.echecs) await ref.update({ echecs: 0 });
    return;
  }
  if (preuve.pin === undefined) {
    // Clé biométrique refusée (appareil réinstallé…) : pas de compteur, le client saisit son PIN.
    throw new HttpsError('failed-precondition', 'Empreinte non reconnue sur ce serveur : saisissez votre code PIN.');
  }
  const echecs = await getFirestore().runTransaction(async (t) => {
    const x = (await t.get(ref)).data() as SecuriteDoc;
    const n = (x.echecs ?? 0) + 1;
    t.update(ref, n >= ECHECS_MAX ? { echecs: n, bloque_le: FieldValue.serverTimestamp() } : { echecs: n });
    return n;
  });
  const nom = appareil.data()!.nom ?? null;
  await traceSecurite(uid, echecs >= ECHECS_MAX ? 'BLOCAGE' : 'ECHEC_PIN', { id: appareilId, nom });
  if (echecs >= ECHECS_MAX) {
    await journalSecurite(uid, emfId, 'CLIENT_COMPTE_BLOQUE_PIN', { echecs, appareil_id: appareilId });
    await notifierSecurite(uid, 'SECURITE_COMPTE_BLOQUE', nom);
  }
  throw new HttpsError('permission-denied', messageEchec(echecs), echecs >= ECHECS_MAX ? { raison: 'PIN_BLOQUE' } : { raison: 'PIN_ERRONE', restants: ECHECS_MAX - echecs });
}

/** Code PIN exigé pour une opération qui fait sortir de l'argent [CPT-03]. */
async function exigerPin(a: ClientActif, data: Record<string, unknown> | undefined): Promise<void> {
  const d = data ?? {};
  await verifierPin(a.c.uid, a.emfId, validerAppareilId(d.appareil_id), { pin: lirePinSaisi(d.pin) });
}

async function etatSecurite(uid: string, appareilId: string, auth: CallableRequest['auth']) {
  const [s, ap] = await Promise.all([securiteRef(uid).get(), appareilRef(uid, appareilId).get()]);
  const x = s.data() as SecuriteDoc | undefined;
  return {
    pin_defini: !!x?.pin_empreinte,
    pin_longueur: x?.pin_longueur ?? null,
    bloque: !!x?.bloque_le,
    revoque: !!ap.data()?.revoque_le,
    biometrie: !!ap.data()?.biometrie_hachage,
    connexion_recente: connexionRecente(auth),
  };
}

/**
 * Appelée à chaque ouverture de session : enregistre l'appareil (le premier, ou un nouveau, ce qui
 * est signalé [SEC-03]) et dit à l'application quoi demander (créer le PIN, le saisir, débloquer).
 * Un appareil déconnecté à distance redevient utilisable après une nouvelle connexion.
 */
export const clientEnregistrerAppareil = appel(async (req) => {
  const c = lireClient(req.auth);
  const id = validerAppareilId(req.data?.appareil_id);
  const nom = texte(req.data?.nom, 60) ?? 'Appareil';
  const plateforme = texte(req.data?.plateforme, 20) ?? 'inconnue';
  const ref = appareilRef(c.uid, id);
  const fiche = (await getFirestore().doc(`utilisateurs/${c.uid}`).get()).data();
  const emfId = typeof fiche?.emf_id === 'string' ? fiche.emf_id : null;
  const d = await ref.get();
  const authTime = Number(req.auth?.token.auth_time ?? 0) * 1000;
  if (!d.exists) {
    const autres = await securiteRef(c.uid).collection('appareils').limit(1).get();
    await ref.set({ nom, plateforme, premier_le: FieldValue.serverTimestamp(), dernier_le: FieldValue.serverTimestamp(), revoque_le: null, biometrie_hachage: null });
    if (!autres.empty) {
      await traceSecurite(c.uid, 'NOUVEL_APPAREIL', { id, nom });
      await journalSecurite(c.uid, emfId, 'CLIENT_NOUVEL_APPAREIL', { appareil_id: id, nom, plateforme });
      // Le nouvel appareil n'a pas encore de jeton : l'alerte arrive sur les autres.
      await notifierSecurite(c.uid, 'SECURITE_NOUVEL_APPAREIL', nom);
    }
  } else {
    const revoque = d.data()!.revoque_le as Timestamp | null;
    if (revoque && authTime > revoque.toMillis()) {
      // Nouvelle connexion après une déconnexion à distance : l'appareil est de nouveau admis.
      await ref.update({ revoque_le: null, dernier_le: FieldValue.serverTimestamp(), nom, plateforme });
      await traceSecurite(c.uid, 'RECONNEXION', { id, nom });
    } else if (!revoque) {
      await ref.update({ dernier_le: FieldValue.serverTimestamp(), nom, plateforme });
    }
  }
  return etatSecurite(c.uid, id, req.auth);
});

export const clientDefinirPin = appel(async (req) => {
  const c = lireClient(req.auth);
  const id = validerAppareilId(req.data?.appareil_id);
  const pin = validerPin(req.data?.pin);
  await exigerAppareil(c.uid, id);
  const { sel, empreinte } = await empreintePin(pin);
  const ref = securiteRef(c.uid);
  await getFirestore().runTransaction(async (t) => {
    const x = (await t.get(ref)).data() as SecuriteDoc | undefined;
    if (x?.pin_empreinte) throw new HttpsError('already-exists', 'Votre code PIN est déjà choisi.');
    t.set(ref, { pin_sel: sel, pin_empreinte: empreinte, pin_longueur: pin.length, echecs: 0, bloque_le: null, maj_le: FieldValue.serverTimestamp() }, { merge: true });
  });
  await traceSecurite(c.uid, 'PIN_CREE', { id });
  return etatSecurite(c.uid, id, req.auth);
});

/** Ouverture de l'application : PIN, ou clé biométrique de l'appareil [SEC-01, SEC-02]. */
export const clientDeverrouiller = appel(async (req) => {
  const c = lireClient(req.auth);
  const id = validerAppareilId(req.data?.appareil_id);
  const fiche = (await getFirestore().doc(`utilisateurs/${c.uid}`).get()).data();
  const biometrie = req.data?.cle_biometrie !== undefined;
  await verifierPin(c.uid, typeof fiche?.emf_id === 'string' ? fiche.emf_id : null, id, biometrie ? { cle: req.data?.cle_biometrie } : { pin: lirePinSaisi(req.data?.pin) });
  const nom = (await appareilRef(c.uid, id).get()).data()?.nom ?? null;
  await appareilRef(c.uid, id).update({ dernier_le: FieldValue.serverTimestamp() });
  await traceSecurite(c.uid, biometrie ? 'OUVERTURE_BIOMETRIE' : 'OUVERTURE_PIN', { id, nom });
  return { ok: true };
});

export const clientChangerPin = appel(async (req) => {
  const c = lireClient(req.auth);
  const id = validerAppareilId(req.data?.appareil_id);
  const nouveau = validerPin(req.data?.nouveau);
  const fiche = (await getFirestore().doc(`utilisateurs/${c.uid}`).get()).data();
  const emfId = typeof fiche?.emf_id === 'string' ? fiche.emf_id : null;
  await verifierPin(c.uid, emfId, id, { pin: lirePinSaisi(req.data?.ancien) });
  const { sel, empreinte } = await empreintePin(nouveau);
  await securiteRef(c.uid).update({ pin_sel: sel, pin_empreinte: empreinte, pin_longueur: nouveau.length, echecs: 0, maj_le: FieldValue.serverTimestamp() });
  await traceSecurite(c.uid, 'PIN_CHANGE', { id });
  await journalSecurite(c.uid, emfId, 'CLIENT_PIN_CHANGE', { appareil_id: id });
  await notifierSecurite(c.uid, 'SECURITE_PIN_CHANGE');
  return etatSecurite(c.uid, id, req.auth);
});

/**
 * PIN oublié ou compte bloqué [SEC-04] : connexion récente (moins de 10 minutes), puis date de
 * naissance et, si l'identité est vérifiée, numéro de la pièce. 5 erreurs : seul
 * l'établissement peut aider.
 */
export const clientReinitialiserPin = appel(async (req) => {
  const c = lireClient(req.auth);
  const id = validerAppareilId(req.data?.appareil_id);
  const nouveau = validerPin(req.data?.nouveau);
  if (!connexionRecente(req.auth)) throw new HttpsError('failed-precondition', 'Pour votre sécurité, reconnectez-vous d’abord.', { raison: 'CONNEXION_ANCIENNE' });
  await exigerAppareil(c.uid, id);
  const db = getFirestore();
  const fiche = (await db.doc(`utilisateurs/${c.uid}`).get()).data();
  if (!fiche) throw new HttpsError('failed-precondition', 'Terminez d’abord votre inscription.');
  const emfId = typeof fiche.emf_id === 'string' ? fiche.emf_id : null;
  const ref = securiteRef(c.uid);
  const x = ((await ref.get()).data() ?? {}) as SecuriteDoc & { echecs_identite?: number };
  if ((x.echecs_identite ?? 0) >= ECHECS_MAX) {
    throw new HttpsError('permission-denied', 'Trop d’essais. Rendez-vous dans votre agence avec votre pièce d’identité pour débloquer votre compte.');
  }
  const identite = req.data?.date_naissance === fiche.date_naissance && (await pieceConforme(fiche, req.data?.numero_piece));
  if (!identite) {
    await ref.set({ echecs_identite: FieldValue.increment(1) }, { merge: true });
    await traceSecurite(c.uid, 'ECHEC_IDENTITE', { id });
    throw new HttpsError('permission-denied', 'Ces informations ne correspondent pas à votre dossier.');
  }
  const { sel, empreinte } = await empreintePin(nouveau);
  await ref.set(
    { pin_sel: sel, pin_empreinte: empreinte, pin_longueur: nouveau.length, echecs: 0, echecs_identite: 0, bloque_le: null, maj_le: FieldValue.serverTimestamp() },
    { merge: true },
  );
  await traceSecurite(c.uid, 'PIN_REINITIALISE', { id });
  await journalSecurite(c.uid, emfId, 'CLIENT_PIN_REINITIALISE', { appareil_id: id, etait_bloque: !!x.bloque_le });
  await notifierSecurite(c.uid, 'SECURITE_PIN_CHANGE');
  return etatSecurite(c.uid, id, req.auth);
});

// ---------------------------------------------------------------- Déblocage par l'agence [SEC-04]
// Après 5 erreurs d'identité (mot de passe ou code PIN oublié), le client ne peut plus rien
// réinitialiser seul : il se présente à son agence avec sa pièce d'identité. Le gestionnaire ou la
// conformité de l'EMF lit les numéro et date de naissance sur la pièce ; le serveur les compare au
// dossier, remet les compteurs à zéro et journalise. Le client refait ensuite lui-même « Mot de
// passe oublié » ou « Code PIN oublié » : l'agence ne connaît jamais ses codes.

/** Client de l'EMF de la personne connectée (sinon refus, sans dire s'il existe). */
async function clientDeLAgence(j: Jeton, uid: unknown) {
  const emfId = emfDuPersonnelClients(j);
  if (typeof uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) throw new HttpsError('invalid-argument', 'Client inconnu.');
  const fiche = (await getFirestore().doc(`utilisateurs/${uid}`).get()).data();
  if (!fiche || fiche.emf_id !== emfId) throw new HttpsError('permission-denied', 'Client introuvable ou inaccessible.');
  return { uid, emfId, fiche };
}

/** Blocages du client, pour sa fiche dans le portail EMF. */
export const emfEtatBlocagesClient = appel(async (req) => {
  const { uid } = await clientDeLAgence(lireJeton(req.auth), req.data?.uid);
  return etatBlocages((await securiteRef(uid).get()).data(), Date.now());
});

/** Déblocage à l'agence, pièce d'identité du client en main. */
export const emfDebloquerClient = appel(async (req) => {
  const j = lireJeton(req.auth);
  const { uid, emfId, fiche } = await clientDeLAgence(j, req.data?.uid);
  const d = validerDeblocage(req.data);
  const ref = securiteRef(uid);
  const avant = etatBlocages((await ref.get()).data(), Date.now());
  if (!aDebloquer(avant)) throw new HttpsError('failed-precondition', 'Ce client n’est pas bloqué : il peut réinitialiser lui-même son mot de passe ou son code PIN.');
  if (d.date_naissance !== fiche.date_naissance) {
    throw new HttpsError('failed-precondition', 'La date de naissance de la pièce ne correspond pas au dossier du client. Déblocage refusé.');
  }
  // Identité déjà vérifiée : la pièce présentée doit être celle du dossier validé.
  if (typeof fiche.dernier_dossier_kyc === 'string') {
    const dossier = (await getFirestore().doc(`dossiers_kyc/${fiche.dernier_dossier_kyc}`).get()).data();
    if (dossier?.numero_piece && !memePiece(d.numero_piece, dossier.numero_piece)) {
      throw new HttpsError('failed-precondition', 'Le numéro de la pièce présentée ne correspond pas à celle du dossier validé. Déblocage refusé.');
    }
  }
  await ref.set({ echecs_identite: 0, mdp_echecs: 0, mdp_bloque_jusqu: null, maj_le: FieldValue.serverTimestamp() }, { merge: true });
  await traceSecurite(uid, 'DEBLOCAGE_AGENCE', null);
  await journaliser(
    j,
    emfId,
    'CLIENT_DEBLOQUE_AGENCE',
    uid,
    { piece_presentee: pieceMasquee(d.numero_piece), note: d.note },
    'SECURITE_CLIENT',
    { echecs_identite: avant.echecs_identite, mot_de_passe_suspendu: avant.mot_de_passe_suspendu_jusqu !== null },
  );
  await notifierSecurite(uid, 'SECURITE_DEBLOQUE');
  return etatBlocages((await ref.get()).data(), Date.now());
});

export const clientActiverBiometrie = appel(async (req) => {
  const c = lireClient(req.auth);
  const id = validerAppareilId(req.data?.appareil_id);
  const fiche = (await getFirestore().doc(`utilisateurs/${c.uid}`).get()).data();
  await verifierPin(c.uid, typeof fiche?.emf_id === 'string' ? fiche.emf_id : null, id, { pin: lirePinSaisi(req.data?.pin) });
  const { cle, hachage } = nouvelleCleBiometrie();
  await appareilRef(c.uid, id).update({ biometrie_hachage: hachage });
  await traceSecurite(c.uid, 'BIOMETRIE_ACTIVEE', { id });
  return { cle_biometrie: cle };
});

export const clientDesactiverBiometrie = appel(async (req) => {
  const c = lireClient(req.auth);
  const id = validerAppareilId(req.data?.appareil_id);
  await exigerAppareil(c.uid, id);
  await appareilRef(c.uid, id).update({ biometrie_hachage: null });
  await traceSecurite(c.uid, 'BIOMETRIE_DESACTIVEE', { id });
  return { ok: true };
});

/** Écran « Sécurité du compte » : appareils et dernières connexions [SEC-06]. */
export const clientSecurite = appel(async (req) => {
  const c = lireClient(req.auth);
  const id = validerAppareilId(req.data?.appareil_id);
  await exigerAppareil(c.uid, id);
  const [appareils, connexions] = await Promise.all([
    securiteRef(c.uid).collection('appareils').get(),
    securiteRef(c.uid).collection('connexions').orderBy('date', 'desc').limit(20).get(),
  ]);
  const iso = (t: unknown) => (t instanceof Timestamp ? t.toDate().toISOString() : null);
  return {
    ...(await etatSecurite(c.uid, id, req.auth)),
    appareils: appareils.docs
      .map((d) => ({ id: d.id, nom: d.data().nom, plateforme: d.data().plateforme, premier_le: iso(d.data().premier_le), dernier_le: iso(d.data().dernier_le), actuel: d.id === id, deconnecte: !!d.data().revoque_le }))
      .sort((a, b) => Number(b.actuel) - Number(a.actuel) || String(b.dernier_le).localeCompare(String(a.dernier_le))),
    connexions: connexions.docs.map((d) => ({ type: d.data().type, appareil: d.data().appareil_nom ?? null, actuel: d.data().appareil_id === id, date: iso(d.data().date) })),
  };
});

/** Déconnexion à distance d'un autre appareil [SEC-06] : il devra se reconnecter. */
export const clientDeconnecterAppareil = appel(async (req) => {
  const c = lireClient(req.auth);
  const id = validerAppareilId(req.data?.appareil_id);
  const cible = validerAppareilId(req.data?.cible);
  await exigerAppareil(c.uid, id);
  if (cible === id) throw new HttpsError('invalid-argument', 'Pour cet appareil, utilisez « Se déconnecter ».');
  const ref = appareilRef(c.uid, cible);
  const d = await ref.get();
  if (!d.exists) throw new HttpsError('not-found', 'Appareil introuvable.');
  await ref.update({ revoque_le: FieldValue.serverTimestamp(), biometrie_hachage: null });
  await traceSecurite(c.uid, 'APPAREIL_DECONNECTE', { id: cible, nom: d.data()!.nom ?? null });
  const fiche = (await getFirestore().doc(`utilisateurs/${c.uid}`).get()).data();
  await journalSecurite(c.uid, typeof fiche?.emf_id === 'string' ? fiche.emf_id : null, 'CLIENT_APPAREIL_DECONNECTE', { appareil_id: cible, depuis: id });
  return { ok: true };
});

/**
 * Suppression du compte par le client [Profil] : code PIN et mot « SUPPRIMER » exigés. Refusée tant
 * qu'il reste de l'argent ou un engagement envers d'autres personnes (suppressionCompte.ts). Le
 * client perd l'accès (connexion, PIN, appareils, numéro réservé) ; sa fiche reste chez son
 * établissement, marquée « Clôturé », avec ses dossiers et son historique.
 */
export const clientSupprimerCompte = appel(async (req) => {
  const a = await lireClientActif(req);
  const id = validerAppareilId(req.data?.appareil_id);
  if (!confirmationValide(req.data?.confirmation)) throw new HttpsError('invalid-argument', `Tapez ${MOT_CONFIRMATION} pour confirmer.`);
  const emfId = a.emfId || null;
  await verifierPin(a.c.uid, emfId, id, { pin: lirePinSaisi(req.data?.pin) });
  const db = getFirestore();
  const uid = a.c.uid;
  const [tontinesMembre, tontinesDemande, collectesMembre, collectesCreees, retraits] = await Promise.all([
    db.collection('tontines').where('membres_uids', 'array-contains', uid).get(),
    db.collection('tontines').where('demandes_uids', 'array-contains', uid).get(),
    db.collection('collectes').where('membres_uids', 'array-contains', uid).get(),
    db.collection('collectes').where('createur_uid', '==', uid).get(),
    emfId
      ? db.collection('validations').where('emf_id', '==', emfId).where('objet.client_uid', '==', uid).where('statut', '==', 'EN_ATTENTE').get()
      : null,
  ]);
  const tontines = new Map<string, string>();
  for (const d of [...tontinesMembre.docs, ...tontinesDemande.docs]) {
    const t = d.data() as TontineDoc;
    if (t.statut === 'RECRUTEMENT' || t.statut === 'EN_COURS') tontines.set(d.id, t.nom);
  }
  const collectes = new Map<string, string>();
  for (const d of [...collectesMembre.docs, ...collectesCreees.docs]) {
    const k = d.data() as CollecteDoc;
    const responsable = k.createur_uid === uid || k.tresorier?.uid === uid || k.validateur?.uid === uid;
    if (responsable && (k.statut === 'OUVERTE' || k.statut === 'CLOTUREE')) collectes.set(d.id, k.titre);
  }
  const pool = a.compte ? await registre() : null;
  const reg = pool && emfId ? await etatRegistre(pool, emfId, uid) : { coffresActifs: 0, operationsEnCours: 0 };
  const compte = pool && a.compte ? await lireCompte(pool, a.compte.id) : null;
  const obstacles = obstaclesSuppression({
    statut: String(a.fiche.statut ?? 'EN_INSCRIPTION'),
    compte: compte ? { solde: Number(compte.solde), statut: compte.statut } : null,
    ...reg,
    retraitsEnValidation: retraits?.size ?? 0,
    tontines: [...tontines.values()],
    collectes: [...collectes.values()],
  });
  if (obstacles.length) throw new HttpsError('failed-precondition', obstacles[0], { raison: 'OBSTACLES', obstacles });

  if (pool && compte) await cloturerCompteEpargne(pool, compte.id);
  const fiche = db.doc(`utilisateurs/${uid}`);
  const journal = db.collection('journal_audit').doc();
  const enAttente = await db.collection('dossiers_kyc').where('utilisateur_id', '==', uid).where('statut', '==', 'SOUMIS').get();
  await db.runTransaction(async (t) => {
    t.update(fiche, {
      statut: 'CLOTURE',
      suppression: { le: FieldValue.serverTimestamp(), par: 'CLIENT' },
      updated_at: FieldValue.serverTimestamp(),
      updated_by: uid,
      audit_id: journal.id,
    });
    if (a.c.telephone) t.delete(telephoneRef(a.c.telephone));
    // Un dossier en attente ne reste pas dans la file de l'établissement.
    for (const d of enAttente.docs) {
      t.update(d.ref, { statut: 'REFUSE', motif: 'Compte supprimé par le client', revu_par: uid, revu_le: FieldValue.serverTimestamp() });
    }
    journalClient(t, journal, { uid }, emfId, 'CLIENT_COMPTE_SUPPRIME', 'CLIENT', uid, {
      statut_avant: a.fiche.statut ?? null,
      compte_epargne_cloture: compte?.id ?? null,
      dossiers_retires: enAttente.size,
    });
  });
  // PIN, mot de passe, appareils (et leurs jetons de notification), historique de connexion.
  await db.recursiveDelete(securiteRef(uid));
  await getAuth().deleteUser(uid).catch((e: { code?: string }) => {
    if (e.code !== 'auth/user-not-found') throw e;
  });
  return { ok: true };
});

// ---------------------------------------------------------------- Tontines du client
// Création, invitation par code, validation des membres par le créateur, garanties, démarrage (ordre
// fixe ou tiré au sort), cotisations [TON-01..09]. La tontine (membres, ordre, règles) est dans
// Firestore ; l'argent dans le registre, qui fait foi : les paiements affichés en sont recopiés.
// Le cycle avance tout seul (retard couvert par la garantie, tour versé, fin de cycle) à chaque
// lecture par un membre, après chaque cotisation, et chaque nuit.

const REGLES_TONTINE_DEFAUT = { penalite_retard_pct: 5, delai_grace_jours: 2, nb_retards_avant_exclusion: 3 };

/** Nombre de tontines qu'un client peut créer (offre Gratuit, la seule ouverte aux clients pour l'instant) ; null = illimité. */
async function droitCreerTontine(): Promise<number | null> {
  const offre = await getFirestore().collection('offres').where('code', '==', 'GRATUIT').limit(1).get();
  const v = offre.docs[0]?.data().droits?.CREER_TONTINE_MAX;
  if (v === null) return null;
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : 0;
}

async function reglesTontinePlateforme() {
  const d = (await getFirestore().doc('parametres_plateforme/tontine').get()).data();
  return { ...REGLES_TONTINE_DEFAUT, ...(d ?? {}) } as typeof REGLES_TONTINE_DEFAUT;
}

async function tauxCommissionTontine(emfId: string, aujourdhui: string): Promise<number> {
  const r = await getFirestore().collection('regles_commission').where('type', '==', 'TOUR_TONTINE').get();
  return tauxCommission(r.docs.map((d) => d.data() as RegleCommission), emfId, aujourdhui);
}

const nomFiche = (f: FirebaseFirestore.DocumentData) => `${f.prenoms ?? ''} ${f.nom ?? ''}`.trim();

function exigerTontineId(v: unknown): string {
  if (typeof v !== 'string' || !/^ton-[0-9a-f]{16}$/.test(v)) throw new HttpsError('invalid-argument', 'Tontine manquante.');
  return v;
}

/** Tontine visible par ce client (membre ou demandeur), dans son EMF. */
async function tontineDuClient(id: string, a: ClientActif): Promise<TontineDoc> {
  const snap = await getFirestore().doc(`tontines/${id}`).get();
  const t = snap.data() as TontineDoc | undefined;
  if (!t || t.emf_id !== a.emfId || !(t.membres_uids.includes(a.c.uid) || (t.demandes_uids ?? []).includes(a.c.uid))) {
    throw new HttpsError('not-found', 'Tontine introuvable.');
  }
  return t;
}

/** Recopie dans Firestore les paiements du registre qui n'y sont pas encore (lus par les membres et l'EMF). */
async function refleterPaiements(id: string, paiements: PaiementTontine[]): Promise<void> {
  const db = getFirestore();
  const existants = new Set((await db.collection(`tontines/${id}/paiements`).select().get()).docs.map((d) => d.id));
  const manquants = paiements.filter((p) => !existants.has(p.operation_id));
  for (let i = 0; i < manquants.length; i += 400) {
    const lot = db.batch();
    for (const p of manquants.slice(i, i + 400)) {
      lot.set(db.doc(`tontines/${id}/paiements/${p.operation_id}`), {
        type: p.type, tour: p.tour, membre_uid: p.membre_uid, montant: p.montant, date: p.date, operation_id: p.operation_id,
      });
    }
    await lot.commit();
  }
}

// ---------------------------------------------------------------- Notifications du client [NOT-01]
// Chaque notification est gardée dans utilisateurs/{uid}/notifications (l'application l'affiche en
// direct), puis envoyée en notification push aux appareils connectés du client. Une notification ne
// fait jamais échouer l'action qui l'a provoquée.

const ERREURS_JETON_PERIME = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token', 'messaging/invalid-argument']);

/**
 * Notifie un client. `cle` : identifiant stable pour les événements qui ne doivent partir qu'une fois
 * (rappels de la nuit, mouvements automatiques) ; sans clé, un identifiant est tiré au hasard.
 */
async function notifier(uid: string, n: Notification, cle?: string): Promise<void> {
  try {
    const ref = getFirestore().collection(`utilisateurs/${uid}/notifications`).doc(cle ?? randomUUID());
    try {
      await ref.create({ ...n, lue: false, cree_le: FieldValue.serverTimestamp() });
    } catch (e) {
      if ((e as { code?: number }).code === 6) return; // ALREADY_EXISTS : déjà envoyée.
      throw e;
    }
    // Pas de service d'envoi dans les émulateurs : la notification reste dans l'application.
    if (process.env.FUNCTIONS_EMULATOR === 'true') return;
    const appareils = await securiteRef(uid).collection('appareils').where('fcm_jeton', '!=', null).get();
    const actifs = appareils.docs.filter((d) => !d.data().revoque_le && typeof d.data().fcm_jeton === 'string');
    if (!actifs.length) return;
    const r = await getMessaging().sendEachForMulticast({
      tokens: actifs.map((d) => d.data().fcm_jeton as string),
      notification: { title: n.titre, body: n.corps },
      data: { notification_id: ref.id, type: n.type, ecran: n.lien.ecran, id: n.lien.id },
      android: { priority: 'high', notification: { channelId: 'ntemo', icon: 'ic_notification', color: '#0045BE' } },
    });
    // Jetons périmés (application désinstallée…) : on les oublie.
    await Promise.all(r.responses.map((x, i) =>
      !x.success && ERREURS_JETON_PERIME.has(x.error?.code ?? '') ? actifs[i].ref.update({ fcm_jeton: null }) : null));
  } catch (e) {
    console.error('Notification non envoyée', uid, n.type, e);
  }
}

const notifierCollecte = (uid: string, type: TypeCollecte, id: string, c: Pick<CollecteDoc, 'titre'>, qui?: string, cle?: string) =>
  notifier(uid, notificationCollecte(type, { collecteId: id, collecte: c.titre, qui }), cle);

const notifierSecurite = (uid: string, type: TypeSecurite, appareil?: string | null) => notifier(uid, notificationSecurite(type, { appareil }));

const notifierTontine = (uid: string, type: TypeTontine, id: string, t: Pick<TontineDoc, 'nom'>, extra: { qui?: string; tour?: number; date?: string } = {}, cle?: string) =>
  notifier(uid, notificationTontine(type, { tontineId: id, tontine: t.nom, ...extra }), cle);

/** L'application enregistre (ou retire, jeton null) le jeton de notification push de cet appareil. */
export const clientJetonNotifications = appel(async (req) => {
  const c = lireClient(req.auth);
  const id = validerAppareilId(req.data?.appareil_id);
  const jeton = req.data?.jeton;
  if (jeton !== null && (typeof jeton !== 'string' || jeton.length < 20 || jeton.length > 4096)) throw new HttpsError('invalid-argument', 'Jeton de notification invalide.');
  await exigerAppareil(c.uid, id);
  // Un même téléphone ne reçoit les notifications que d'un seul compte : le dernier connecté.
  if (jeton) {
    const autres = await getFirestore().collectionGroup('appareils').where('fcm_jeton', '==', jeton).get();
    await Promise.all(autres.docs.filter((d) => d.ref.path !== appareilRef(c.uid, id).path).map((d) => d.ref.update({ fcm_jeton: null })));
  }
  await appareilRef(c.uid, id).update({ fcm_jeton: jeton, fcm_maj_le: FieldValue.serverTimestamp() });
  return { ok: true };
});

/** Marque des notifications comme lues (toutes si `ids` est absent). */
export const clientNotificationsLues = appel(async (req) => {
  const c = lireClient(req.auth);
  const col = getFirestore().collection(`utilisateurs/${c.uid}/notifications`);
  const ids = req.data?.ids;
  let refs;
  if (Array.isArray(ids)) {
    if (ids.length > 100 || ids.some((x) => typeof x !== 'string' || !/^[\w+-]{1,200}$/.test(x))) throw new HttpsError('invalid-argument', 'Notifications invalides.');
    refs = (ids as string[]).map((x) => col.doc(x));
  } else {
    refs = (await col.where('lue', '==', false).limit(400).get()).docs.map((d) => d.ref);
  }
  const lot = getFirestore().batch();
  for (const r of refs) lot.set(r, { lue: true }, { merge: true });
  if (refs.length) await lot.commit();
  return { lues: refs.length };
});

/**
 * Réclamations [SUP-02..05] : chaque message public du support (réponse, demande d'informations,
 * résolution, rejet) prévient le client. Ni les notes internes ni ses propres messages.
 */
export const onReclamationMessage = onDocumentCreated({ document: 'reclamations/{id}/messages/{mid}', retry: true }, async (event) => {
  const m = event.data?.data();
  const type = m ? typeNotificationReclamation(m) : null;
  if (!type) return;
  const rec = (await getFirestore().doc(`reclamations/${event.params.id}`).get()).data();
  const uid = rec?.utilisateur_id;
  if (typeof uid !== 'string' || !uid) return;
  await notifier(uid, notificationReclamation(type, { reclamationId: event.params.id, numero: String(rec?.numero ?? '') }),
    cleNotification(type, event.params.mid, null, uid));
});

/**
 * Invitation par numéro : la personne est prévenue par un déclencheur, après la réponse au créateur.
 * Ainsi, le temps de réponse ne trahit pas si le numéro a un compte NTÊMO.
 */
export const onTontineInvitation = onDocumentUpdated('tontines/{id}', async (event) => {
  const avant = event.data?.before.data() as TontineDoc | undefined;
  const apres = event.data?.after.data() as TontineDoc | undefined;
  if (!apres || apres.statut !== 'RECRUTEMENT') return;
  for (const tel of nouveauxInvites(avant?.invitations_tel, apres.invitations_tel)) {
    const fiches = await getFirestore().collection('utilisateurs')
      .where('telephone', '==', telephoneLisible(tel)).where('emf_id', '==', apres.emf_id).limit(2).get();
    for (const f of fiches.docs) {
      if (f.data().statut !== 'ACTIF' || apres.membres_uids.includes(f.id)) continue;
      await notifierTontine(f.id, 'TONTINE_INVITATION', event.params.id, apres, { qui: apres.createur_nom }, cleNotification('TONTINE_INVITATION', event.params.id, null, f.id));
    }
  }
});

/**
 * Fait avancer le cycle d'une tontine en cours (voir actionsAutomatiques) et recopie les paiements.
 * Sans danger si deux appels se croisent : chaque mouvement a une référence unique.
 */
async function avancerTontine(id: string): Promise<{ t: TontineDoc; paiements: PaiementTontine[] }> {
  const ref = getFirestore().doc(`tontines/${id}`);
  const t = (await ref.get()).data() as TontineDoc;
  const pool = await registre();
  let paiements = await paiementsTontine(pool, id);
  if (t.statut === 'EN_COURS') {
    const jour = aujourdhuiBrazzaville();
    for (let i = 0; i < 100; i++) {
      const etat = etatCycle(parametresMoteur(t), paiements, jour);
      const actions = actionsAutomatiques(t, etat, jour);
      if (!actions.length) {
        if (etat.termine) {
          await ref.update({ statut: 'TERMINEE', updated_at: FieldValue.serverTimestamp() });
          t.statut = 'TERMINEE';
        }
        break;
      }
      try {
        for (const x of actions) {
          await mouvementTontine(pool, {
            reference: referenceAction(id, x), emfId: t.emf_id, tontineId: id, type: x.type, tour: x.tour, membreUid: x.membre_uid, montant: x.montant, frais: x.frais,
          });
          const type: TypeTontine | null = x.type === 'GARANTIE_MOBILISEE' ? 'GARANTIE_MOBILISEE' : x.type === 'VERSEMENT_TOUR' ? 'CAGNOTTE_VERSEE' : null;
          if (type && x.tour !== null) await notifierTontine(x.membre_uid, type, id, t, { tour: x.tour }, cleNotification(type, id, x.tour, x.membre_uid));
        }
      } catch (e) {
        // Ex. compte du bénéficiaire gelé : le cycle reprendra plus tard, l'EMF le voit dans le portail.
        console.error('Tontine : mouvement automatique impossible', id, e);
        paiements = await paiementsTontine(pool, id);
        break;
      }
      paiements = await paiementsTontine(pool, id);
    }
  }
  await refleterPaiements(id, paiements);
  return { t, paiements };
}

/** Journal d'une action du cycle faite sans geste du client (prélèvement, signalement à l'EMF). */
async function journalTontineSysteme(t: TontineDoc, action: string, objetId: string, apres: unknown, objetType = 'TONTINE') {
  await getFirestore().collection('journal_audit').add({
    horodatage: FieldValue.serverTimestamp(), acteur_type: 'SYSTEME', acteur_id: 'cycle-tontine', action,
    objet_type: objetType, objet_id: objetId, valeur_avant: null, valeur_apres: apres, emf_id: t.emf_id,
  });
}

/**
 * Prélèvements automatiques du jour (décision du 24/12/2026), pour les membres qui l'ont activé avec
 * leur PIN. Même référence qu'une cotisation payée à la main : jamais payée deux fois. Si l'épargne ne
 * suffit pas (ou si le compte est gelé), le membre est prévenu et on réessaie le lendemain, tant que
 * dure le délai de grâce ; ensuite la garantie paie, comme pour tout membre. Rend vrai si un prélèvement
 * a été fait (le tour est peut-être complet : il faut faire avancer le cycle).
 */
async function prelevementsTontine(id: string, t: TontineDoc, paiements: PaiementTontine[], seulement?: string): Promise<boolean> {
  if (t.statut !== 'EN_COURS' || !t.date_debut) return false;
  const jour = aujourdhuiBrazzaville();
  const pool = await registre();
  let fait = false;
  for (const { uid, cotisation } of cotisationsAPrelever(t, etatCycle(parametresMoteur(t), paiements, jour), jour)) {
    if (seulement && uid !== seulement) continue;
    try {
      const fiche = (await getFirestore().doc(`utilisateurs/${uid}`).get()).data();
      if (!fiche || ['BLOQUE', 'SUSPENDU', 'CLOTURE'].includes(fiche.statut)) throw new Error('Compte du client inutilisable.');
      const { operation, deja } = await mouvementTontine(pool, {
        reference: referenceCotisation(id, cotisation.tour, uid), emfId: t.emf_id, tontineId: id, type: 'COTISATION', tour: cotisation.tour, membreUid: uid,
        montant: t.montant_cotisation,
      });
      fait = true;
      if (deja) continue;
      await journalTontineSysteme(t, 'TONTINE_COTISATION_PRELEVEE', operation.id, { tontine_id: id, tour: cotisation.tour, membre_uid: uid, montant: t.montant_cotisation }, 'OPERATION');
      await notifierTontine(uid, 'COTISATION_PRELEVEE', id, t, { tour: cotisation.tour }, cleNotification('COTISATION_PRELEVEE', id, cotisation.tour, uid));
    } catch (e) {
      console.warn('Tontine : prélèvement automatique impossible', id, cotisation.tour, uid, (e as Error).message);
      // Une notification par jour d'échec au plus.
      await notifierTontine(uid, 'COTISATION_PRELEVEMENT_ECHEC', id, t, { tour: cotisation.tour }, `${cleNotification('COTISATION_PRELEVEMENT_ECHEC', id, cotisation.tour, uid)}-${jour}`);
    }
  }
  return fait;
}

/**
 * Retards répétés (décision du 24/12/2026) : le membre est averti à un retard du seuil ; au seuil, le
 * créateur est invité à l'exclure ou à le garder. Un membre déjà servi (ou le créateur) n'est pas exclu :
 * son cas est transmis à l'EMF, une seule fois, et le créateur en est informé.
 */
async function signalerRetards(id: string, t: TontineDoc, etat: EtatCycle): Promise<void> {
  for (const a of avertissementsRetards(t, etat)) {
    await notifierTontine(a.uid, 'TONTINE_RETARD_AVERTISSEMENT', id, t, {}, cleNotification('TONTINE_RETARD_AVERTISSEMENT', id, a.incidents, a.uid));
  }
  for (const s of signalementsRetards(t, etat)) {
    if (s.suite === 'EXCLUSION') {
      await notifierTontine(t.createur_uid, 'TONTINE_EXCLUSION_PROPOSEE', id, t, { qui: s.nom }, cleNotification('TONTINE_EXCLUSION_PROPOSEE', id, s.incidents, s.uid));
      continue;
    }
    const ref = getFirestore().doc(`tontines/${id}`);
    const nouveau = await getFirestore().runTransaction(async (tx) => {
      const x = (await tx.get(ref)).data() as TontineDoc;
      if ((x.cas_emf ?? []).some((c) => c.uid === s.uid)) return false;
      tx.update(ref, { cas_emf: [...(x.cas_emf ?? []), { uid: s.uid, nom: s.nom, incidents: s.incidents, le: aujourdhuiBrazzaville() }], updated_at: FieldValue.serverTimestamp() });
      return true;
    });
    if (!nouveau) continue;
    t.cas_emf = [...(t.cas_emf ?? []), { uid: s.uid, nom: s.nom, incidents: s.incidents, le: aujourdhuiBrazzaville() }];
    await journalTontineSysteme(t, 'TONTINE_CAS_EMF', id, { membre_uid: s.uid, nom: s.nom, incidents: s.incidents, deja_servi: dejaServi(etat, s.uid) });
    await notifierTontine(s.uid, 'TONTINE_CAS_EMF', id, t, {}, cleNotification('TONTINE_CAS_EMF', id, null, s.uid));
    if (s.uid !== t.createur_uid) {
      await notifierTontine(t.createur_uid, 'TONTINE_CAS_EMF_CREATEUR', id, t, { qui: s.nom }, cleNotification('TONTINE_CAS_EMF_CREATEUR', id, null, s.uid));
    }
  }
}

/** Garantie versée par chaque membre (déposé, moins mobilisé, restitué et retenu). */
function garantiesParMembre(paiements: readonly PaiementTontine[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of paiements) {
    const signe = p.type === 'GARANTIE_DEPOT' ? 1 : ['GARANTIE_MOBILISEE', 'RESTITUTION_GARANTIE', 'PENALITE'].includes(p.type) ? -1 : 0;
    if (signe) m.set(p.membre_uid, (m.get(p.membre_uid) ?? 0) + signe * p.montant);
  }
  return m;
}

/** Ce que l'application montre d'une tontine à ce client. */
function vueTontine(id: string, t: TontineDoc, paiements: PaiementTontine[], uid: string) {
  const jour = aujourdhuiBrazzaville();
  const garanties = garantiesParMembre(paiements);
  const createur = t.createur_uid === uid;
  const membre = t.membres.find((m) => m.uid === uid) ?? null;
  let etat: EtatCycle | null = null;
  if (t.date_debut && (t.statut === 'EN_COURS' || t.statut === 'TERMINEE')) etat = etatCycle(parametresMoteur(t), paiements, jour);
  const nomDe = (u: string | null) => t.membres.find((m) => m.uid === u)?.nom ?? '';
  const tourCourant = etat?.tour_courant ?? null;
  // Avant le démarrage : la cagnotte prévue (nombre de membres annoncé) ; ensuite : celle du tour en
  // cours (ou du dernier), qui tient compte des membres exclus.
  const tourAffiche = etat ? etat.tours[(tourCourant ?? etat.tours.length) - 1] ?? null : null;
  const cagnotte = tourAffiche ? tourAffiche.cagnotte : t.montant_cotisation * (t.date_debut ? t.membres.length : t.nb_membres);
  const commission = tourAffiche ? tourAffiche.commission : Math.round((cagnotte * t.taux_commission) / 100);
  const etatMoi = etat?.membres.find((m) => m.membre.uid === uid) ?? null;
  const tourMoi = etat?.tours.find((x) => x.beneficiaire_uid === uid) ?? null;
  const signalements = createur && etat ? signalementsRetards(t, etat) : [];
  return {
    id,
    nom: t.nom,
    description: t.description,
    statut: t.statut,
    createur_nom: t.createur_nom,
    est_createur: createur,
    est_membre: membre !== null,
    demande_en_attente: !membre && (t.demandes_uids ?? []).includes(uid),
    montant_cotisation: t.montant_cotisation,
    frequence: t.frequence,
    nb_membres: t.nb_membres,
    date_debut: t.date_debut,
    mode_ordre: t.mode_ordre,
    graine_tirage: t.graine_tirage,
    montant_garantie: t.montant_garantie,
    taux_commission: t.taux_commission,
    penalite_retard: t.penalite_retard,
    delai_grace_jours: t.delai_grace_jours,
    nb_retards_avant_exclusion: t.nb_retards_avant_exclusion,
    cagnotte,
    net_par_tour: cagnotte - commission,
    code_invitation: membre ? t.code_invitation : null,
    tour_courant: tourCourant,
    membres: [...t.membres]
      .sort((a, b) => a.rang - b.rang)
      .map((m) => ({
        nom: m.nom,
        rang: m.rang,
        est_moi: m.uid === uid,
        est_createur: m.uid === t.createur_uid,
        garantie_versee: (garanties.get(m.uid) ?? 0) >= t.montant_garantie,
        cotisation_tour_courant: tourCourant ? (etat!.cotisations.find((c) => c.tour === tourCourant && c.membre_uid === m.uid)?.statut ?? null) : null,
        retards: etat?.membres.find((x) => x.membre.uid === m.uid)?.retards ?? 0,
        incidents: etat?.membres.find((x) => x.membre.uid === m.uid)?.incidents ?? 0,
        exclu: m.statut === 'EXCLU',
      })),
    // Seul le créateur décide des exclusions [décision du 24/12/2026].
    exclusions_proposees: signalements.filter((x) => x.suite === 'EXCLUSION').map((x) => ({ uid: x.uid, nom: x.nom, incidents: x.incidents })),
    cas_emf: createur ? (t.cas_emf ?? []).map((c) => ({ nom: c.nom, incidents: c.incidents, le: c.le })) : [],
    // Seul le créateur voit les demandes, avec le numéro, pour reconnaître les personnes [TON-03].
    demandes: createur ? (t.demandes ?? []).map((d) => ({ uid: d.uid, nom: d.nom, telephone: d.telephone })) : [],
    // Invitations par numéro en attente : le créateur les suit et peut les annuler.
    invitations: createur && t.statut === 'RECRUTEMENT' ? (t.invitations ?? []).map((i) => ({ telephone: telephoneLisible(i.telephone), invite_le: i.invite_le })) : [],
    tours: (etat?.tours ?? []).map((x) => ({ numero: x.numero, date: x.date, beneficiaire: nomDe(x.beneficiaire_uid), est_moi: x.beneficiaire_uid === uid, statut: x.statut, net: x.net, collecte: x.collecte })),
    moi: membre
      ? {
          rang: membre.rang,
          garantie: garanties.get(uid) ?? 0,
          garantie_a_verser: membre.statut === 'EXCLU' ? 0 : Math.max(0, t.montant_garantie - (garanties.get(uid) ?? 0)),
          prochaine_cotisation: etat && t.statut === 'EN_COURS' ? prochaineCotisation(etat, uid, jour) : null,
          mon_tour: tourMoi ? { numero: tourMoi.numero, date: tourMoi.date, statut: tourMoi.statut, net: tourMoi.net } : null,
          retards: etatMoi?.retards ?? 0,
          penalites_dues: etatMoi?.penalites_dues ?? 0,
          incidents: etatMoi?.incidents ?? 0,
          exclu: membre.statut === 'EXCLU',
          prelevement_auto: (t.prelevement_auto_uids ?? []).includes(uid),
          cas_emf: (t.cas_emf ?? []).some((c) => c.uid === uid),
        }
      : null,
  };
}

async function vuePour(id: string, uid: string) {
  const { t, paiements } = await avancerTontine(id);
  return vueTontine(id, t, paiements, uid);
}

export const clientTontines = appel(async (req) => {
  const a = await lireClientActif(req);
  const db = getFirestore();
  const [membre, demandeur, creees, max, regles, invite] = await Promise.all([
    db.collection('tontines').where('membres_uids', 'array-contains', a.c.uid).get(),
    db.collection('tontines').where('demandes_uids', 'array-contains', a.c.uid).get(),
    db.collection('tontines').where('createur_uid', '==', a.c.uid).get(),
    droitCreerTontine(),
    reglesTontinePlateforme(),
    a.c.telephone ? db.collection('tontines').where('invitations_tel', 'array-contains', a.c.telephone).get() : null,
  ]);
  const ids = [...new Set([...membre.docs, ...demandeur.docs].filter((d) => d.data().emf_id === a.emfId).map((d) => d.id))];
  const tontines = [];
  for (const id of ids) tontines.push(await vuePour(id, a.c.uid));
  const ordre = { EN_COURS: 0, RECRUTEMENT: 1, TERMINEE: 2, ANNULEE: 3 } as Record<string, number>;
  tontines.sort((x, y) => ordre[x.statut] - ordre[y.statut] || x.nom.localeCompare(y.nom));
  const actives = creees.docs.filter((d) => ['RECRUTEMENT', 'EN_COURS'].includes(d.data().statut)).length;
  return {
    peut_creer: a.compte !== null && Number(a.fiche.niveau_kyc ?? 0) >= 2 && (max === null || actives < max),
    creer_max: max,
    regles: { penalite_retard_pct: regles.penalite_retard_pct, delai_grace_jours: regles.delai_grace_jours },
    tontines,
    // Invitations reçues sur son numéro : seulement dans son établissement, tant que la tontine recrute.
    invitations: (invite?.docs ?? [])
      .filter((d) => {
        const t = d.data() as TontineDoc;
        return t.emf_id === a.emfId && t.statut === 'RECRUTEMENT' && !t.membres_uids.includes(a.c.uid);
      })
      .map((d) => apercuInvitation(d.id, d.data() as TontineDoc, a.c.telephone)),
  };
});

/** Ce que voit la personne invitée avant de répondre : la tontine et son règlement. */
function apercuInvitation(id: string, t: TontineDoc, telephone: string) {
  return {
    id,
    nom: t.nom,
    description: t.description,
    createur_nom: t.createur_nom,
    statut: t.statut,
    montant_cotisation: t.montant_cotisation,
    frequence: t.frequence,
    nb_membres: t.nb_membres,
    nb_inscrits: t.membres.length,
    mode_ordre: t.mode_ordre,
    montant_garantie: t.montant_garantie,
    taux_commission: t.taux_commission,
    penalite_retard: t.penalite_retard,
    delai_grace_jours: t.delai_grace_jours,
    invite_le: (t.invitations ?? []).find((i) => i.telephone === telephone)?.invite_le ?? null,
  };
}

export const clientCreerTontine = appel(async (req) => {
  const v = validerNouvelleTontine(req.data ?? {});
  const a = await lireClientActif(req);
  exigerCompteUtilisable(a);
  const id = idTontine(a.c.uid, v.reference);
  const db = getFirestore();
  const ref = db.doc(`tontines/${id}`);
  const existante = await ref.get();
  if (existante.exists) return vuePour(id, a.c.uid);
  const max = await droitCreerTontine();
  const actives = (await db.collection('tontines').where('createur_uid', '==', a.c.uid).get()).docs.filter((d) =>
    ['RECRUTEMENT', 'EN_COURS'].includes(d.data().statut),
  ).length;
  if (max !== null && actives >= max) {
    throw new HttpsError('failed-precondition', max === 0
      ? 'Votre offre ne permet pas encore de créer une tontine. Vous pouvez rejoindre celle d’un proche avec son code.'
      : `Votre offre permet ${max} tontine${max > 1 ? 's' : ''} créée${max > 1 ? 's' : ''} à la fois.`);
  }
  const jour = aujourdhuiBrazzaville();
  const [regles, taux] = await Promise.all([reglesTontinePlateforme(), tauxCommissionTontine(a.emfId, jour)]);
  const nom = nomFiche(a.fiche);
  const createur: MembreDoc = { uid: a.c.uid, nom, telephone: telephoneLisible(a.c.telephone), rang: 1, statut: 'ACTIF', accepte_le: jour };
  // Le code d'invitation doit être unique : on en tire un autre en cas de collision (rarissime).
  let code = nouveauCode();
  for (let i = 0; i < 5 && !(await db.collection('tontines').where('code_invitation', '==', code).limit(1).get()).empty; i++) code = nouveauCode();
  const t: TontineDoc = {
    emf_id: a.emfId,
    nom: v.nom,
    description: v.description,
    createur_uid: a.c.uid,
    createur_nom: nom,
    montant_cotisation: v.montant_cotisation,
    frequence: v.frequence,
    nb_membres: v.nb_membres,
    date_debut: null,
    mode_ordre: v.mode_ordre,
    graine_tirage: null,
    // Une cotisation d'avance, selon la présentation [TON-04].
    montant_garantie: v.montant_cotisation,
    taux_commission: taux,
    penalite_retard: penaliteFcfa(v.montant_cotisation, regles.penalite_retard_pct),
    delai_grace_jours: regles.delai_grace_jours,
    nb_retards_avant_exclusion: regles.nb_retards_avant_exclusion,
    code_invitation: code,
    reference_creation: v.reference,
    statut: 'RECRUTEMENT',
    membres: [createur],
    membres_uids: [a.c.uid],
    demandes: [],
    demandes_uids: [],
  };
  try {
    await ref.create({ ...t, created_at: FieldValue.serverTimestamp(), updated_at: FieldValue.serverTimestamp() });
    await journalArgent(a, 'CLIENT_TONTINE_CREEE', id, { nom: v.nom, cotisation: v.montant_cotisation, frequence: v.frequence, nb_membres: v.nb_membres, mode_ordre: v.mode_ordre }, 'TONTINE');
  } catch (e) {
    if ((e as { code?: number }).code !== 6) throw e;
  }
  return vuePour(id, a.c.uid);
});

/** Tontine en recrutement à partir de son code, dans l'EMF du client. */
async function tontineParCode(code: string, emfId: string): Promise<{ id: string; t: TontineDoc }> {
  const r = await getFirestore().collection('tontines').where('code_invitation', '==', code).limit(1).get();
  const d = r.docs[0];
  const t = d?.data() as TontineDoc | undefined;
  if (!d || !t || t.emf_id !== emfId) throw new HttpsError('not-found', 'Aucune tontine avec ce code dans votre établissement.');
  return { id: d.id, t };
}

export const clientApercuTontine = appel(async (req) => {
  const code = normaliserCode(req.data?.code);
  const a = await lireClientActif(req);
  const { id, t } = await tontineParCode(code, a.emfId);
  return {
    id,
    nom: t.nom,
    description: t.description,
    createur_nom: t.createur_nom,
    statut: t.statut,
    montant_cotisation: t.montant_cotisation,
    frequence: t.frequence,
    nb_membres: t.nb_membres,
    nb_inscrits: t.membres.length,
    mode_ordre: t.mode_ordre,
    montant_garantie: t.montant_garantie,
    taux_commission: t.taux_commission,
    penalite_retard: t.penalite_retard,
    delai_grace_jours: t.delai_grace_jours,
    deja_membre: t.membres_uids.includes(a.c.uid),
    demande_en_attente: (t.demandes_uids ?? []).includes(a.c.uid),
  };
});

export const clientRejoindreTontine = appel(async (req) => {
  const code = normaliserCode(req.data?.code);
  if (req.data?.accepte_reglement !== true) throw new HttpsError('invalid-argument', 'Lisez et acceptez le règlement de la tontine.');
  const a = await lireClientActif(req);
  exigerCompteUtilisable(a);
  const { id } = await tontineParCode(code, a.emfId);
  const ref = getFirestore().doc(`tontines/${id}`);
  let nouvelle: TontineDoc | null = null;
  await getFirestore().runTransaction(async (tx) => {
    nouvelle = null;
    const t = (await tx.get(ref)).data() as TontineDoc;
    if (t.membres_uids.includes(a.c.uid) || t.demandes_uids.includes(a.c.uid)) return;
    if (t.statut !== 'RECRUTEMENT') throw new HttpsError('failed-precondition', 'Cette tontine n’accepte plus de nouveaux membres.');
    if (t.membres.length >= t.nb_membres) throw new HttpsError('failed-precondition', 'Cette tontine est complète.');
    const d: DemandeDoc = { uid: a.c.uid, nom: nomFiche(a.fiche), telephone: telephoneLisible(a.c.telephone), accepte_le: aujourdhuiBrazzaville() };
    tx.update(ref, { demandes: [...t.demandes, d], demandes_uids: [...t.demandes_uids, a.c.uid], updated_at: FieldValue.serverTimestamp() });
    nouvelle = t;
  });
  await journalArgent(a, 'CLIENT_TONTINE_DEMANDE', id, { code }, 'TONTINE');
  const tn = nouvelle as TontineDoc | null;
  if (tn) await notifierTontine(tn.createur_uid, 'TONTINE_DEMANDE', id, tn, { qui: nomFiche(a.fiche) });
  return vuePour(id, a.c.uid);
});

export const clientDeciderMembre = appel(async (req) => {
  const id = exigerTontineId(req.data?.tontine_id);
  const uid = texte(req.data?.uid, 128);
  if (!uid) throw new HttpsError('invalid-argument', 'Personne manquante.');
  const accepter = req.data?.accepter === true;
  const a = await lireClientActif(req);
  const ref = getFirestore().doc(`tontines/${id}`);
  let decidee: TontineDoc | null = null;
  await getFirestore().runTransaction(async (tx) => {
    decidee = null;
    const t = (await tx.get(ref)).data() as TontineDoc | undefined;
    if (!t || t.emf_id !== a.emfId || t.createur_uid !== a.c.uid) throw new HttpsError('permission-denied', 'Seul le créateur de la tontine décide des membres.');
    const d = t.demandes.find((x) => x.uid === uid);
    if (!d) return;
    decidee = t;
    const demandes = t.demandes.filter((x) => x.uid !== uid);
    const maj: Record<string, unknown> = { demandes, demandes_uids: demandes.map((x) => x.uid), updated_at: FieldValue.serverTimestamp() };
    if (accepter) {
      if (t.statut !== 'RECRUTEMENT') throw new HttpsError('failed-precondition', 'La tontine a déjà commencé.');
      if (t.membres.length >= t.nb_membres) throw new HttpsError('failed-precondition', 'La tontine est complète.');
      const m: MembreDoc = { uid: d.uid, nom: d.nom, telephone: d.telephone, rang: t.membres.length + 1, statut: 'ACTIF', accepte_le: d.accepte_le };
      maj.membres = [...t.membres, m];
      maj.membres_uids = [...t.membres_uids, d.uid];
    }
    tx.update(ref, maj);
  });
  await journalArgent(a, accepter ? 'CLIENT_TONTINE_MEMBRE_ACCEPTE' : 'CLIENT_TONTINE_MEMBRE_REFUSE', id, { membre_uid: uid }, 'TONTINE');
  const td = decidee as TontineDoc | null;
  if (td) await notifierTontine(uid, accepter ? 'TONTINE_DEMANDE_ACCEPTEE' : 'TONTINE_DEMANDE_REFUSEE', id, td);
  return vuePour(id, a.c.uid);
});

/** Le créateur invite une personne par son numéro [TON-03]. La réponse ne dit pas si le numéro a un compte. */
export const clientInviterTontine = appel(async (req) => {
  const id = exigerTontineId(req.data?.tontine_id);
  const telephone = validerTelephone(req.data?.telephone);
  const a = await lireClientActif(req);
  exigerCompteUtilisable(a);
  const ref = getFirestore().doc(`tontines/${id}`);
  await getFirestore().runTransaction(async (tx) => {
    const t = (await tx.get(ref)).data() as TontineDoc | undefined;
    if (!t || t.emf_id !== a.emfId || t.createur_uid !== a.c.uid) throw new HttpsError('permission-denied', 'Seul le créateur de la tontine invite des membres.');
    tx.update(ref, { ...ajouterInvitation(t, telephone, a.c.telephone, aujourdhuiBrazzaville()), updated_at: FieldValue.serverTimestamp() });
  });
  await journalArgent(a, 'CLIENT_TONTINE_INVITATION', id, { telephone: telephoneLisible(telephone) }, 'TONTINE');
  return vuePour(id, a.c.uid);
});

/** Le créateur annule une invitation encore sans réponse. */
export const clientAnnulerInvitation = appel(async (req) => {
  const id = exigerTontineId(req.data?.tontine_id);
  const telephone = validerTelephone(req.data?.telephone);
  const a = await lireClientActif(req);
  const ref = getFirestore().doc(`tontines/${id}`);
  await getFirestore().runTransaction(async (tx) => {
    const t = (await tx.get(ref)).data() as TontineDoc | undefined;
    if (!t || t.emf_id !== a.emfId || t.createur_uid !== a.c.uid) throw new HttpsError('permission-denied', 'Seul le créateur de la tontine gère les invitations.');
    tx.update(ref, { ...retirerInvitation(t, telephone), updated_at: FieldValue.serverTimestamp() });
  });
  await journalArgent(a, 'CLIENT_TONTINE_INVITATION_ANNULEE', id, { telephone: telephoneLisible(telephone) }, 'TONTINE');
  return vuePour(id, a.c.uid);
});

/**
 * La personne invitée répond. Accepter exige d'avoir lu le règlement : elle devient membre tout de
 * suite et verse ensuite sa garantie. Refuser retire l'invitation, sans prévenir personne d'autre.
 */
export const clientRepondreInvitation = appel(async (req) => {
  const id = exigerTontineId(req.data?.tontine_id);
  const accepter = req.data?.accepter === true;
  if (accepter && req.data?.accepte_reglement !== true) throw new HttpsError('invalid-argument', 'Lisez et acceptez le règlement de la tontine.');
  const a = await lireClientActif(req);
  if (accepter) exigerCompteUtilisable(a);
  if (!a.c.telephone) throw new HttpsError('failed-precondition', 'Aucun numéro sur votre compte.');
  const ref = getFirestore().doc(`tontines/${id}`);
  let invitante: TontineDoc | null = null;
  await getFirestore().runTransaction(async (tx) => {
    const t = (await tx.get(ref)).data() as TontineDoc | undefined;
    if (!t || !(t.invitations_tel ?? []).includes(a.c.telephone)) throw new HttpsError('not-found', 'Cette invitation n’existe plus.');
    invitante = t;
    if (t.emf_id !== a.emfId) throw new HttpsError('failed-precondition', 'Cette tontine est dans un autre établissement que le vôtre.');
    const maj = accepter
      ? accepterInvitation(t, { uid: a.c.uid, nom: nomFiche(a.fiche), telephone: a.c.telephone }, aujourdhuiBrazzaville())
      : retirerInvitation(t, a.c.telephone);
    tx.update(ref, { ...maj, updated_at: FieldValue.serverTimestamp() });
  });
  await journalArgent(a, accepter ? 'CLIENT_TONTINE_INVITATION_ACCEPTEE' : 'CLIENT_TONTINE_INVITATION_REFUSEE', id, {}, 'TONTINE');
  const ti = invitante as TontineDoc | null;
  if (accepter && ti) await notifierTontine(ti.createur_uid, 'TONTINE_INVITATION_ACCEPTEE', id, ti, { qui: nomFiche(a.fiche) });
  return accepter ? vuePour(id, a.c.uid) : { refusee: true };
});

export const clientVerserGarantie = appel(async (req) => {
  const id = exigerTontineId(req.data?.tontine_id);
  const a = await lireClientActif(req);
  exigerCompteUtilisable(a);
  await exigerPin(a, req.data);
  const t = await tontineDuClient(id, a);
  if (!t.membres_uids.includes(a.c.uid)) throw new HttpsError('failed-precondition', 'Le créateur doit d’abord accepter votre demande.');
  if (t.statut !== 'RECRUTEMENT' && t.statut !== 'EN_COURS') throw new HttpsError('failed-precondition', 'Cette tontine est terminée.');
  if (t.membres.find((m) => m.uid === a.c.uid)?.statut === 'EXCLU') throw new HttpsError('failed-precondition', 'Vous êtes exclu de cette tontine : vous n’avez plus de garantie à verser.');
  const pool = await registre();
  const paiements = await paiementsTontine(pool, id);
  const montant = t.montant_garantie - (garantiesParMembre(paiements).get(a.c.uid) ?? 0);
  if (montant <= 0) throw new HttpsError('failed-precondition', 'Votre garantie est déjà versée.');
  const n = paiements.filter((p) => p.type === 'GARANTIE_DEPOT' && p.membre_uid === a.c.uid).length + 1;
  const { operation } = await mouvementTontine(pool, {
    reference: `${id}-gar-${a.c.uid}-${n}`, emfId: a.emfId, tontineId: id, type: 'GARANTIE_DEPOT', tour: null, membreUid: a.c.uid, montant,
    initiateur: { type: 'UTILISATEUR', id: a.c.uid },
  });
  await journalArgent(a, 'CLIENT_TONTINE_GARANTIE', operation.id, { tontine_id: id, montant });
  return vuePour(id, a.c.uid);
});

export const clientQuitterTontine = appel(async (req) => {
  const id = exigerTontineId(req.data?.tontine_id);
  const a = await lireClientActif(req);
  const t = await tontineDuClient(id, a);
  if (t.statut !== 'RECRUTEMENT') throw new HttpsError('failed-precondition', 'Une tontine commencée ne se quitte pas : parlez-en au créateur et à votre établissement.');
  const ref = getFirestore().doc(`tontines/${id}`);
  const createur = t.createur_uid === a.c.uid;
  let partants: string[] = [];
  await getFirestore().runTransaction(async (tx) => {
    const x = (await tx.get(ref)).data() as TontineDoc;
    if (x.statut !== 'RECRUTEMENT') throw new HttpsError('failed-precondition', 'La tontine vient de commencer.');
    if (createur) {
      partants = x.membres_uids;
      tx.update(ref, { statut: 'ANNULEE', demandes: [], demandes_uids: [], updated_at: FieldValue.serverTimestamp() });
      return;
    }
    const demandes = x.demandes.filter((d) => d.uid !== a.c.uid);
    const membres = x.membres.filter((m) => m.uid !== a.c.uid).map((m, i) => ({ ...m, rang: i + 1 }));
    partants = x.membres_uids.includes(a.c.uid) ? [a.c.uid] : [];
    tx.update(ref, { membres, membres_uids: membres.map((m) => m.uid), demandes, demandes_uids: demandes.map((d) => d.uid), updated_at: FieldValue.serverTimestamp() });
  });
  // Les garanties versées reviennent sur l'épargne.
  const pool = await registre();
  const paiements = await paiementsTontine(pool, id);
  const garanties = garantiesParMembre(paiements);
  for (const uid of partants) {
    const montant = garanties.get(uid) ?? 0;
    if (montant <= 0) continue;
    const n = paiements.filter((p) => p.type === 'RESTITUTION_GARANTIE' && p.membre_uid === uid).length + 1;
    await mouvementTontine(pool, { reference: `${id}-depart-${uid}-${n}`, emfId: a.emfId, tontineId: id, type: 'RESTITUTION_GARANTIE', tour: null, membreUid: uid, montant });
  }
  await journalArgent(a, createur ? 'CLIENT_TONTINE_ANNULEE' : 'CLIENT_TONTINE_QUITTEE', id, null, 'TONTINE');
  if (createur) {
    for (const uid of partants.filter((u) => u !== a.c.uid)) await notifierTontine(uid, 'TONTINE_ANNULEE', id, t, { qui: nomFiche(a.fiche) });
  }
  await refleterPaiements(id, await paiementsTontine(pool, id));
  return { statut: createur ? 'ANNULEE' : 'QUITTEE' };
});

export const clientDemarrerTontine = appel(async (req) => {
  const id = exigerTontineId(req.data?.tontine_id);
  const debut = texte(req.data?.date_debut, 10);
  const a = await lireClientActif(req);
  const jour = aujourdhuiBrazzaville();
  const limite = dateBrazzaville(new Date(Date.now() + 60 * 86_400_000));
  if (!debut || !/^\d{4}-\d{2}-\d{2}$/.test(debut) || debut < jour || debut > limite) {
    throw new HttpsError('invalid-argument', 'Choisissez la date du premier tour : à partir d’aujourd’hui, dans les 60 jours.');
  }
  const t = await tontineDuClient(id, a);
  if (t.createur_uid !== a.c.uid) throw new HttpsError('permission-denied', 'Seul le créateur démarre la tontine.');
  const garanties = garantiesParMembre(await paiementsTontine(await registre(), id));
  const ref = getFirestore().doc(`tontines/${id}`);
  await getFirestore().runTransaction(async (tx) => {
    const x = (await tx.get(ref)).data() as TontineDoc;
    if (x.statut !== 'RECRUTEMENT') throw new HttpsError('failed-precondition', 'Cette tontine a déjà commencé.');
    if (x.membres.length < 3) throw new HttpsError('failed-precondition', 'Il faut au moins 3 membres pour démarrer.');
    const sansGarantie = x.membres.filter((m) => (garanties.get(m.uid) ?? 0) < x.montant_garantie).map((m) => m.nom);
    if (sansGarantie.length) throw new HttpsError('failed-precondition', `Garantie pas encore versée : ${sansGarantie.join(', ')}.`);
    // Ordre de passage : ordre d'arrivée, ou tirage au sort vérifiable dont la graine est publiée [TON-02].
    let membres = x.membres;
    let graine: string | null = null;
    if (x.mode_ordre === 'TIRAGE') {
      graine = randomBytes(8).toString('hex');
      const ordre = tirageAuSort(x.membres_uids, graine);
      membres = ordre.map((uid, i) => ({ ...x.membres.find((m) => m.uid === uid)!, rang: i + 1 }));
    }
    tx.update(ref, {
      statut: 'EN_COURS', date_debut: debut, graine_tirage: graine, membres, membres_uids: membres.map((m) => m.uid),
      nb_membres: membres.length, demandes: [], demandes_uids: [], invitations: [], invitations_tel: [], updated_at: FieldValue.serverTimestamp(),
    });
  });
  await journalArgent(a, 'CLIENT_TONTINE_DEMARREE', id, { date_debut: debut }, 'TONTINE');
  for (const uid of t.membres_uids.filter((u) => u !== a.c.uid)) await notifierTontine(uid, 'TONTINE_DEMARREE', id, t, { date: debut });
  return vuePour(id, a.c.uid);
});

export const clientCotiser = appel(async (req) => {
  const id = exigerTontineId(req.data?.tontine_id);
  const a = await lireClientActif(req);
  exigerCompteUtilisable(a);
  await exigerPin(a, req.data);
  await tontineDuClient(id, a);
  const { t, paiements } = await avancerTontine(id);
  if (t.statut !== 'EN_COURS') throw new HttpsError('failed-precondition', 'Cette tontine n’est pas en cours.');
  if (!t.membres_uids.includes(a.c.uid)) throw new HttpsError('permission-denied', 'Vous n’êtes pas membre de cette tontine.');
  if (t.membres.find((m) => m.uid === a.c.uid)?.statut === 'EXCLU') throw new HttpsError('failed-precondition', 'Vous êtes exclu de cette tontine : vous ne cotisez plus.');
  const prochaine = prochaineCotisation(etatCycle(parametresMoteur(t), paiements, aujourdhuiBrazzaville()), a.c.uid, aujourdhuiBrazzaville());
  if (!prochaine) throw new HttpsError('failed-precondition', 'Vous êtes à jour de vos cotisations.');
  if (!prochaine.payable) throw new HttpsError('failed-precondition', `La prochaine cotisation (tour ${prochaine.tour}) pourra être payée 7 jours avant le ${prochaine.date.split('-').reverse().join('/')}.`);
  const { operation, deja } = await mouvementTontine(await registre(), {
    reference: referenceCotisation(id, prochaine.tour, a.c.uid), emfId: a.emfId, tontineId: id, type: 'COTISATION', tour: prochaine.tour, membreUid: a.c.uid,
    montant: t.montant_cotisation, initiateur: { type: 'UTILISATEUR', id: a.c.uid },
  });
  if (!deja) await journalArgent(a, 'CLIENT_TONTINE_COTISATION', operation.id, { tontine_id: id, tour: prochaine.tour, montant: t.montant_cotisation });
  return vuePour(id, a.c.uid);
});

/**
 * Prélèvement automatique des cotisations (décision du 24/12/2026) : le membre l'active avec son PIN,
 * ce qui vaut accord pour débiter son épargne à chaque date de tour. Il le coupe quand il veut, sans
 * PIN. Activé alors qu'une cotisation est due : elle est prélevée tout de suite.
 */
export const clientPrelevementAuto = appel(async (req) => {
  const id = exigerTontineId(req.data?.tontine_id);
  const actif = req.data?.actif;
  if (typeof actif !== 'boolean') throw new HttpsError('invalid-argument', 'Choix manquant.');
  const a = await lireClientActif(req);
  const t = await tontineDuClient(id, a);
  const m = t.membres.find((x) => x.uid === a.c.uid);
  if (!m) throw new HttpsError('permission-denied', 'Vous n’êtes pas membre de cette tontine.');
  if (actif) {
    if (m.statut !== 'ACTIF') throw new HttpsError('failed-precondition', 'Vous ne cotisez plus dans cette tontine.');
    if (t.statut !== 'RECRUTEMENT' && t.statut !== 'EN_COURS') throw new HttpsError('failed-precondition', 'Cette tontine est terminée.');
    exigerCompteUtilisable(a);
    await exigerPin(a, req.data);
  }
  const deja = (t.prelevement_auto_uids ?? []).includes(a.c.uid);
  if (deja !== actif) {
    await getFirestore().doc(`tontines/${id}`).update({
      prelevement_auto_uids: actif ? FieldValue.arrayUnion(a.c.uid) : FieldValue.arrayRemove(a.c.uid),
      updated_at: FieldValue.serverTimestamp(),
    });
    await journalArgent(a, actif ? 'CLIENT_TONTINE_PRELEVEMENT_ACTIVE' : 'CLIENT_TONTINE_PRELEVEMENT_COUPE', id, { actif }, 'TONTINE');
  }
  if (actif) {
    const { t: x, paiements } = await avancerTontine(id);
    if (await prelevementsTontine(id, x, paiements, a.c.uid)) await avancerTontine(id);
  }
  return vuePour(id, a.c.uid);
});

/** Le créateur exclut un membre qui cumule les retards (il confirme ; rien n'est automatique). */
export const clientExclureMembre = appel(async (req) => decisionRetards(req, 'EXCLURE'));
/** Le créateur garde le membre : on ne le lui propose plus avant un nouveau retard. */
export const clientGarderMembre = appel(async (req) => decisionRetards(req, 'GARDER'));

async function decisionRetards(req: CallableRequest, decision: 'EXCLURE' | 'GARDER') {
  const id = exigerTontineId(req.data?.tontine_id);
  const membreUid = req.data?.membre_uid;
  if (typeof membreUid !== 'string' || !/^[\w-]{1,128}$/.test(membreUid)) throw new HttpsError('invalid-argument', 'Membre manquant.');
  const a = await lireClientActif(req);
  const t0 = await tontineDuClient(id, a);
  if (t0.createur_uid !== a.c.uid) throw new HttpsError('permission-denied', 'Seul le créateur de la tontine décide.');
  const { paiements } = await avancerTontine(id);
  const ref = getFirestore().doc(`tontines/${id}`);
  const jour = aujourdhuiBrazzaville();
  const t = await getFirestore().runTransaction(async (tx) => {
    const x = (await tx.get(ref)).data() as TontineDoc;
    if (x.statut !== 'EN_COURS') throw new HttpsError('failed-precondition', 'Cette tontine n’est pas en cours.');
    const etat = etatCycle(parametresMoteur(x), paiements, jour);
    const maj = decision === 'EXCLURE' ? exclureMembre(x, membreUid, etat, jour) : garderMembre(x, membreUid, etat);
    tx.update(ref, { ...maj, updated_at: FieldValue.serverTimestamp() });
    return x;
  });
  const nom = t.membres.find((m) => m.uid === membreUid)?.nom ?? '';
  await journalArgent(a, decision === 'EXCLURE' ? 'CLIENT_TONTINE_MEMBRE_EXCLU' : 'CLIENT_TONTINE_MEMBRE_GARDE', id, { membre_uid: membreUid, nom }, 'TONTINE');
  if (decision === 'EXCLURE') {
    await notifierTontine(membreUid, 'TONTINE_EXCLU', id, t, {}, cleNotification('TONTINE_EXCLU', id, null, membreUid));
    for (const uid of t.membres_uids.filter((u) => u !== membreUid && u !== a.c.uid)) {
      await notifierTontine(uid, 'TONTINE_MEMBRE_EXCLU', id, t, { qui: nom }, cleNotification('TONTINE_MEMBRE_EXCLU', id, null, `${uid}-${membreUid}`));
    }
  }
  // Le tour en cours peut maintenant être complet : vuePour fait avancer le cycle.
  return vuePour(id, a.c.uid);
}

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

// ---------------------------------------------------------------- Collectes du client
// [COT-01..06, RG-05, RG-07] Un client vérifié crée une collecte (mariage, deuil, église…) : il en
// est le trésorier et désigne un validateur, client vérifié du même EMF. Les proches contribuent
// depuis leur épargne avec le code d'invitation. Un retrait est demandé par le trésorier et approuvé
// par le validateur ; au-delà du seuil de double validation de l'EMF, l'EMF approuve aussi (même
// circuit que les retraits mobile money). L'argent va sur l'épargne du trésorier, moins la commission.

/** Participer aux collectes : droit de l'offre Gratuit (refusé seulement s'il est explicitement retiré). */
async function exigerDroitCollecte(): Promise<void> {
  const offre = await getFirestore().collection('offres').where('code', '==', 'GRATUIT').limit(1).get();
  if (offre.docs[0]?.data().droits?.PARTICIPER_COLLECTE === false) {
    throw new HttpsError('failed-precondition', 'Votre offre ne permet pas de participer aux collectes.');
  }
}

async function tauxCommissionCollecte(emfId: string, aujourdhui: string): Promise<number> {
  const r = await getFirestore().collection('regles_commission').where('type', '==', 'RETRAIT_COLLECTE').get();
  return tauxCommission(r.docs.map((d) => d.data() as RegleCommission), emfId, aujourdhui, 'RETRAIT_COLLECTE');
}

function exigerCollecteId(v: unknown): string {
  if (typeof v !== 'string' || !/^[A-Za-z0-9_-]{3,64}$/.test(v)) throw new HttpsError('invalid-argument', 'Collecte manquante.');
  return v;
}

/** Collecte dont ce client est membre (trésorier, validateur ou contributeur), dans son EMF. */
async function collecteDuClient(id: string, a: ClientActif): Promise<CollecteDoc> {
  const c = (await getFirestore().doc(`collectes/${id}`).get()).data() as CollecteDoc | undefined;
  if (!c || c.emf_id !== a.emfId || !c.membres_uids.includes(a.c.uid)) throw new HttpsError('not-found', 'Collecte introuvable.');
  return c;
}

async function collecteParCode(code: string, emfId: string): Promise<{ id: string; c: CollecteDoc }> {
  const r = await getFirestore().collection('collectes').where('code_invitation', '==', code).limit(1).get();
  const d = r.docs[0];
  const c = d?.data() as CollecteDoc | undefined;
  if (!d || !c || c.emf_id !== emfId) throw new HttpsError('not-found', 'Aucune collecte avec ce code dans votre établissement.');
  return { id: d.id, c };
}

const maintenantIso = () => new Date().toISOString();

/**
 * Retrait transmis à l'EMF : recopie la décision de l'établissement (payé, refusé, demande expirée)
 * sur le retrait, lu par les membres et par le portail.
 */
async function suivreRetrait(collecteId: string, id: string, r: RetraitDoc): Promise<RetraitDoc> {
  if (r.statut !== 'VALIDE' || !r.validation_emf_id) return r;
  const v = (await getFirestore().doc(`validations/${r.validation_emf_id}`).get()).data();
  if (!v) return r;
  let maj: Partial<RetraitDoc> | null = null;
  if (v.execution?.statut === 'EXECUTE') maj = { statut: 'EXECUTE', operation_id: v.execution.operation_id ?? null };
  else if (v.execution?.statut === 'ECHEC') maj = { statut: 'REJETE', motif_rejet: `Paiement impossible : ${v.execution.message ?? 'erreur du registre'}` };
  else if (v.statut === 'REJETEE') maj = { statut: 'REJETE', motif_rejet: `Refusé par l’établissement${v.motif_rejet ? ` : ${v.motif_rejet}` : '.'}` };
  else if (v.statut === 'EN_ATTENTE' && v.expire_le instanceof Timestamp && v.expire_le.toMillis() <= Date.now()) {
    maj = { statut: 'REJETE', motif_rejet: 'L’établissement n’a pas répondu dans les 48 heures : demandez un nouveau retrait.' };
  }
  if (!maj) return r;
  await getFirestore().doc(`collectes/${collecteId}/retraits/${id}`).update({ ...maj, maj_le: FieldValue.serverTimestamp() });
  return { ...r, ...maj };
}

type RoleCollecte = 'TRESORIER' | 'VALIDATEUR' | 'CONTRIBUTEUR';

/** Ce que l'application montre d'une collecte à ce client. */
async function vueCollecte(id: string, c: CollecteDoc, uid: string) {
  const ref = getFirestore().doc(`collectes/${id}`);
  const [contribs, retraitsSnap] = await Promise.all([
    ref.collection('contributions').orderBy('date', 'desc').get(),
    ref.collection('retraits').orderBy('date', 'desc').get(),
  ]);
  const retraits = await Promise.all(retraitsSnap.docs.map(async (d) => ({ id: d.id, r: await suivreRetrait(id, d.id, d.data() as RetraitDoc) })));
  const solde = registreConfigure() ? await soldeCollecte(await registre(), c.emf_id, id) : 0;
  const enCours = retraits.some((x) => retraitEnCours(x.r));
  // Collecte clôturée dont le dernier retrait a vidé le compte : soldée.
  if (c.statut === 'CLOTUREE' && solde === 0 && !enCours) {
    await ref.update({ statut: 'SOLDEE', updated_at: FieldValue.serverTimestamp() });
    c = { ...c, statut: 'SOLDEE' };
  }
  const role: RoleCollecte = c.tresorier.uid === uid ? 'TRESORIER' : c.validateur.uid === uid ? 'VALIDATEUR' : 'CONTRIBUTEUR';
  const responsable = role !== 'CONTRIBUTEUR';
  // Les responsables voient toujours tout ; les contributeurs, selon le choix du créateur [COT-03].
  const voitMontants = responsable || c.afficher_montants;
  const liste = contribs.docs.map((d) => d.data() as { contributeur_uid: string | null; nom: string; montant: number; date: string; anonyme: boolean });
  const total = liste.reduce((s, x) => s + x.montant, 0);
  const jour = aujourdhuiBrazzaville();
  return {
    id,
    titre: c.titre,
    description: c.description,
    categorie: c.categorie,
    statut: c.statut,
    ouverte: collecteOuverte(c, jour),
    createur_nom: c.createur_nom,
    tresorier: c.tresorier.nom,
    validateur: c.validateur.nom,
    role,
    montant_objectif: c.montant_objectif,
    date_cloture: c.date_cloture,
    afficher_montants: c.afficher_montants,
    code_invitation: c.code_invitation,
    taux_commission: c.taux_commission,
    total: voitMontants ? total : null,
    progression: voitMontants && c.montant_objectif ? Math.min(100, Math.round((total / c.montant_objectif) * 100)) : null,
    solde: responsable ? solde : null,
    nb_contributeurs: new Set(liste.map((x) => x.contributeur_uid ?? x.nom)).size,
    mes_contributions: liste.filter((x) => x.contributeur_uid === uid).reduce((s, x) => s + x.montant, 0),
    contributions: (voitMontants ? liste : liste.filter((x) => x.contributeur_uid === uid)).slice(0, 100).map((x) => ({
      // Contribution anonyme : le nom n'est montré qu'à son auteur (l'EMF le voit dans le portail).
      nom: x.anonyme && x.contributeur_uid !== uid ? 'Anonyme' : x.nom,
      montant: x.montant,
      date: x.date,
      moi: x.contributeur_uid === uid,
      anonyme: x.anonyme,
    })),
    retraits: retraits.map(({ id: rid, r }) => ({
      id: rid,
      montant: r.montant,
      commission: r.commission,
      motif: r.motif,
      beneficiaire: r.beneficiaire,
      statut: r.statut,
      date: r.date,
      motif_rejet: r.motif_rejet ?? null,
      validations: r.validations.map((v) => ({ nom: v.nom, role: v.role, date: v.date })),
      attente_emf: r.statut === 'VALIDE',
      a_decider: role === 'VALIDATEUR' && r.statut === 'VALIDE_TRESORIER',
    })),
    peut_retirer: role === 'TRESORIER' && (c.statut === 'OUVERTE' || c.statut === 'CLOTUREE') && solde > 0 && !enCours,
    peut_cloturer: role === 'TRESORIER' && c.statut === 'OUVERTE' && !enCours,
  };
}

async function vueCollectePour(id: string, uid: string) {
  const c = (await getFirestore().doc(`collectes/${id}`).get()).data() as CollecteDoc;
  return vueCollecte(id, c, uid);
}

export const clientCollectes = appel(async (req) => {
  const a = await lireClientActif(req);
  const snap = await getFirestore().collection('collectes').where('membres_uids', 'array-contains', a.c.uid).get();
  const vues = await Promise.all(snap.docs.filter((d) => d.data().emf_id === a.emfId).map((d) => vueCollecte(d.id, d.data() as CollecteDoc, a.c.uid)));
  const ordre = { OUVERTE: 0, CLOTUREE: 1, SOLDEE: 2, ANNULEE: 3 } as const;
  vues.sort((x, y) => ordre[x.statut] - ordre[y.statut] || x.titre.localeCompare(y.titre, 'fr'));
  return { collectes: vues };
});

export const clientCreerCollecte = appel(async (req) => {
  const jour = aujourdhuiBrazzaville();
  const v = validerNouvelleCollecte(req.data ?? {}, jour);
  const a = await lireClientActif(req);
  exigerCompteUtilisable(a);
  await exigerDroitCollecte();
  const id = idCollecte(a.c.uid, v.reference);
  const db = getFirestore();
  const ref = db.doc(`collectes/${id}`);
  if ((await ref.get()).exists) return vueCollectePour(id, a.c.uid);
  if (v.validateur_telephone === a.c.telephone) throw new ErreurCollecte('Le validateur doit être une autre personne que vous : chaque retrait est approuvé par deux personnes.');
  const trouve = await db.collection('utilisateurs').where('telephone', '==', telephoneLisible(v.validateur_telephone)).limit(5).get();
  const val = trouve.docs.find((d) => d.data().emf_id === a.emfId && d.data().statut !== 'CLOTURE');
  if (!val) throw new ErreurCollecte('Aucun client de votre établissement avec ce numéro. Le validateur doit avoir un compte NTÊMO Fin.');
  const fv = val.data();
  if (Number(fv.niveau_kyc ?? 0) < 2 || ['BLOQUE', 'SUSPENDU', 'CLOTURE'].includes(fv.statut)) {
    throw new ErreurCollecte('Le validateur doit avoir fait vérifier son identité par l’établissement.');
  }
  const nom = nomFiche(a.fiche);
  let code = nouveauCode();
  for (let i = 0; i < 5 && !(await db.collection('collectes').where('code_invitation', '==', code).limit(1).get()).empty; i++) code = nouveauCode();
  const c: CollecteDoc = {
    emf_id: a.emfId,
    titre: v.titre,
    description: v.description,
    categorie: v.categorie,
    createur_uid: a.c.uid,
    createur_nom: nom,
    montant_objectif: v.montant_objectif,
    date_cloture: v.date_cloture,
    afficher_montants: v.afficher_montants,
    taux_commission: await tauxCommissionCollecte(a.emfId, jour),
    code_invitation: code,
    reference_creation: v.reference,
    statut: 'OUVERTE',
    tresorier: { uid: a.c.uid, nom },
    validateur: { uid: val.id, nom: nomFiche(fv) },
    membres_uids: [a.c.uid, val.id],
  };
  try {
    await ref.create({ ...c, created_at: FieldValue.serverTimestamp(), updated_at: FieldValue.serverTimestamp() });
    await journalArgent(a, 'CLIENT_COLLECTE_CREEE', id, { titre: v.titre, categorie: v.categorie, objectif: v.montant_objectif, validateur: val.id }, 'COLLECTE');
    await notifierCollecte(val.id, 'COLLECTE_VALIDATEUR', id, c, nom);
  } catch (e) {
    if ((e as { code?: number }).code !== 6) throw e;
  }
  return vueCollectePour(id, a.c.uid);
});

/** Collecte à partir de son code, avant de contribuer. */
export const clientApercuCollecte = appel(async (req) => {
  const code = normaliserCode(req.data?.code);
  const a = await lireClientActif(req);
  const { id, c } = await collecteParCode(code, a.emfId);
  const total = c.afficher_montants
    ? (await getFirestore().collection(`collectes/${id}/contributions`).get()).docs.reduce((s, d) => s + Number(d.data().montant ?? 0), 0)
    : null;
  return {
    id,
    titre: c.titre,
    description: c.description,
    categorie: c.categorie,
    createur_nom: c.createur_nom,
    tresorier: c.tresorier.nom,
    statut: c.statut,
    ouverte: collecteOuverte(c, aujourdhuiBrazzaville()),
    montant_objectif: c.montant_objectif,
    date_cloture: c.date_cloture,
    total,
    progression: total !== null && c.montant_objectif ? Math.min(100, Math.round((total / c.montant_objectif) * 100)) : null,
    deja_membre: c.membres_uids.includes(a.c.uid),
  };
});

/** Contribution depuis l'épargne [COT-02] : avec le code (première fois) ou depuis la collecte. */
export const clientContribuer = appel(async (req) => {
  const reference = exigerReference(req.data?.reference);
  const montant = exigerMontantContribution(req.data?.montant);
  const a = await lireClientActif(req);
  const compte = exigerCompteUtilisable(a);
  await exigerDroitCollecte();
  const { id, c } = req.data?.code !== undefined
    ? await collecteParCode(normaliserCode(req.data.code), a.emfId)
    : await (async () => {
        const id = exigerCollecteId(req.data?.collecte_id);
        return { id, c: await collecteDuClient(id, a) };
      })();
  if (!collecteOuverte(c, aujourdhuiBrazzaville())) throw new ErreurCollecte('Cette collecte ne reçoit plus de contributions.');
  await exigerPin(a, req.data);
  const { operation, deja } = await contribuerCollecteDepuisEpargne(await registre(), {
    reference: `app-col-${a.c.uid}-${reference}`,
    emfId: a.emfId,
    collecteId: id,
    compteClientId: compte.id,
    montant,
    initiateur: { type: 'UTILISATEUR', id: a.c.uid },
    canal: 'APP',
  });
  const db = getFirestore();
  // Reflet lu par les membres et par le portail (l'identifiant est celui de l'opération : pas de doublon).
  await db.doc(`collectes/${id}/contributions/${operation.id}`).set(
    { contributeur_uid: a.c.uid, nom: nomFiche(a.fiche), montant, date: maintenantIso(), anonyme: req.data?.anonyme === true, operation_id: operation.id },
    { merge: true },
  );
  if (!c.membres_uids.includes(a.c.uid)) await db.doc(`collectes/${id}`).update({ membres_uids: FieldValue.arrayUnion(a.c.uid), updated_at: FieldValue.serverTimestamp() });
  if (!deja) {
    await journalArgent(a, 'CLIENT_COLLECTE_CONTRIBUTION', operation.id, { collecte_id: id, montant }, 'OPERATION');
    // Contribution anonyme : le trésorier n'apprend pas le nom par la notification.
    if (c.tresorier.uid !== a.c.uid) {
      await notifierCollecte(c.tresorier.uid, 'COLLECTE_CONTRIBUTION', id, c, req.data?.anonyme === true ? undefined : nomFiche(a.fiche),
        cleNotification('COLLECTE_CONTRIBUTION', operation.id, null, c.tresorier.uid));
    }
  }
  return vueCollectePour(id, a.c.uid);
});

/** Le trésorier demande un retrait vers son épargne [COT-04, RG-07]. */
export const clientDemanderRetrait = appel(async (req) => {
  const id = exigerCollecteId(req.data?.collecte_id);
  const reference = exigerReference(req.data?.reference);
  const montant = exigerMontantContribution(req.data?.montant);
  const motif = texte(req.data?.motif, 120);
  if (!motif || motif.length < 3) throw new ErreurCollecte('Indiquez le motif du retrait (3 caractères au moins).');
  const a = await lireClientActif(req);
  exigerCompteUtilisable(a);
  const c = await collecteDuClient(id, a);
  if (c.tresorier.uid !== a.c.uid) throw new HttpsError('permission-denied', 'Seul le trésorier de la collecte demande un retrait.');
  if (c.statut !== 'OUVERTE' && c.statut !== 'CLOTUREE') throw new ErreurCollecte('Cette collecte est terminée.');
  const db = getFirestore();
  const rid = idRetrait(id, reference);
  const ref = db.doc(`collectes/${id}/retraits/${rid}`);
  if ((await ref.get()).exists) return vueCollectePour(id, a.c.uid);
  const enCours = (await db.collection(`collectes/${id}/retraits`).where('statut', 'in', ['DEMANDE', 'VALIDE_TRESORIER', 'VALIDE']).limit(1).get());
  if (!enCours.empty) throw new ErreurCollecte('Un retrait attend déjà sa validation : attendez la décision avant d’en demander un autre.');
  const commission = commissionRetrait(montant, c.taux_commission);
  const solde = await soldeCollecte(await registre(), a.emfId, id);
  if (montant + commission > solde) {
    throw new ErreurCollecte(`La collecte a ${solde.toLocaleString('fr-FR')} FCFA : avec la commission de ${c.taux_commission} %, ce retrait demande ${(montant + commission).toLocaleString('fr-FR')} FCFA.`);
  }
  await exigerPin(a, req.data);
  const date = maintenantIso();
  const r: RetraitDoc = {
    montant,
    commission,
    montant_brut: montant + commission,
    motif,
    beneficiaire: c.tresorier.nom,
    beneficiaire_uid: a.c.uid,
    statut: 'VALIDE_TRESORIER',
    validations: [{ uid: a.c.uid, nom: c.tresorier.nom, role: 'TRESORIER', date }],
    date,
    reference: `app-colret-${rid}`,
    validation_emf_id: null,
    operation_id: null,
    motif_rejet: null,
  };
  try {
    await ref.create({ ...r, cree_le: FieldValue.serverTimestamp() });
    await journalArgent(a, 'CLIENT_COLLECTE_RETRAIT_DEMANDE', rid, { collecte_id: id, montant, commission, motif }, 'COLLECTE');
    await notifierCollecte(c.validateur.uid, 'COLLECTE_RETRAIT_A_APPROUVER', id, c, c.tresorier.nom, cleNotification('COLLECTE_RETRAIT_A_APPROUVER', rid, null, c.validateur.uid));
  } catch (e) {
    if ((e as { code?: number }).code !== 6) throw e;
  }
  return vueCollectePour(id, a.c.uid);
});

/**
 * Le validateur approuve (code PIN) ou refuse le retrait demandé par le trésorier. Approuvé : payé
 * tout de suite, ou transmis à l'EMF au-delà de son seuil de double validation.
 */
export const clientDeciderRetrait = appel(async (req) => {
  const id = exigerCollecteId(req.data?.collecte_id);
  const rid = texte(req.data?.retrait_id, 40);
  if (!rid || !/^ret-[0-9a-f]{16}$/.test(rid)) throw new HttpsError('invalid-argument', 'Retrait manquant.');
  const approuver = req.data?.approuver === true;
  const a = await lireClientActif(req);
  const c = await collecteDuClient(id, a);
  if (c.validateur.uid !== a.c.uid) throw new HttpsError('permission-denied', 'Seul le validateur de la collecte décide des retraits.');
  const db = getFirestore();
  const ref = db.doc(`collectes/${id}/retraits/${rid}`);
  const r0 = (await ref.get()).data() as RetraitDoc | undefined;
  if (!r0) throw new HttpsError('not-found', 'Retrait introuvable.');
  if (r0.statut !== 'VALIDE_TRESORIER') throw new ErreurCollecte('Ce retrait a déjà été traité.');

  if (!approuver) {
    const motif = texte(req.data?.motif, 200);
    if (!motif || motif.length < 3) throw new ErreurCollecte('Indiquez pourquoi vous refusez ce retrait.');
    await db.runTransaction(async (t) => {
      const x = (await t.get(ref)).data() as RetraitDoc;
      if (x.statut !== 'VALIDE_TRESORIER') throw new ErreurCollecte('Ce retrait a déjà été traité.');
      t.update(ref, { statut: 'REJETE', motif_rejet: `Refusé par ${c.validateur.nom} : ${motif}`, maj_le: FieldValue.serverTimestamp() });
    });
    await journalArgent(a, 'CLIENT_COLLECTE_RETRAIT_REFUSE', rid, { collecte_id: id, motif }, 'COLLECTE');
    await notifierCollecte(r0.beneficiaire_uid, 'COLLECTE_RETRAIT_REFUSE', id, c, c.validateur.nom, cleNotification('COLLECTE_RETRAIT_REFUSE', rid, null, r0.beneficiaire_uid));
    return vueCollectePour(id, a.c.uid);
  }

  await exigerPin(a, req.data);
  const validation: ValidationRetrait = { uid: a.c.uid, nom: c.validateur.nom, role: 'VALIDATEUR', date: maintenantIso() };
  const seuil = (await db.doc(`emf/${a.emfId}`).get()).data()?.parametres?.seuil_retrait_double_validation;
  const versEmf = exigeDoubleValidation(r0.montant_brut, seuil);
  const validationId = `colret-${rid}`;
  // Deux personnes distinctes ont validé (RG-07) : on passe à « VALIDE » d'un seul coup (pas de double décision).
  await db.runTransaction(async (t) => {
    const x = (await t.get(ref)).data() as RetraitDoc;
    if (x.statut !== 'VALIDE_TRESORIER') throw new ErreurCollecte('Ce retrait a déjà été traité.');
    t.update(ref, { statut: 'VALIDE', validations: [...x.validations, validation], validation_emf_id: versEmf ? validationId : null, maj_le: FieldValue.serverTimestamp() });
  });
  if (versEmf) {
    await db.doc(`validations/${validationId}`).set({
      emf_id: a.emfId,
      type: 'RETRAIT_COLLECTE',
      statut: 'EN_ATTENTE',
      montant: r0.montant_brut,
      objet: {
        collecte_id: id,
        collecte_titre: c.titre,
        retrait_id: rid,
        beneficiaire: c.tresorier.nom,
        beneficiaire_uid: r0.beneficiaire_uid,
        commission: r0.commission,
        reference: r0.reference,
        validations_groupe: [`${c.tresorier.nom} (trésorier)`, `${c.validateur.nom} (validateur)`],
        motif: r0.motif,
      },
      demandeur: { type: 'CLIENT', uid: c.tresorier.uid, nom: c.tresorier.nom },
      signatures_requises: 1,
      approbateurs: [],
      signatures: {},
      created_at: FieldValue.serverTimestamp(),
      expire_le: Timestamp.fromMillis(Date.now() + 48 * 3_600_000),
    });
    await journalArgent(a, 'CLIENT_COLLECTE_RETRAIT_A_VALIDER', rid, { collecte_id: id, montant: r0.montant_brut, seuil }, 'COLLECTE');
    await notifierCollecte(r0.beneficiaire_uid, 'COLLECTE_RETRAIT_TRANSMIS', id, c, c.validateur.nom);
    return vueCollectePour(id, a.c.uid);
  }
  try {
    const { operation } = await retirerCollecteVersEpargne(await registre(), {
      reference: r0.reference,
      emfId: a.emfId,
      collecteId: id,
      beneficiaireUid: r0.beneficiaire_uid,
      montant: r0.montant_brut,
      commission: r0.commission,
      initiateur: { type: 'UTILISATEUR', id: a.c.uid },
    });
    await ref.update({ statut: 'EXECUTE', operation_id: operation.id, maj_le: FieldValue.serverTimestamp() });
    await journalArgent(a, 'CLIENT_COLLECTE_RETRAIT_PAYE', operation.id, { collecte_id: id, retrait_id: rid, montant: r0.montant, commission: r0.commission }, 'OPERATION');
    await notifierCollecte(r0.beneficiaire_uid, 'COLLECTE_RETRAIT_PAYE', id, c, undefined, cleNotification('COLLECTE_RETRAIT_PAYE', rid, null, r0.beneficiaire_uid));
  } catch (e) {
    const message = e instanceof ErreurRegistre ? e.message : 'erreur du registre';
    await ref.update({ statut: 'REJETE', motif_rejet: `Paiement impossible : ${message}`, maj_le: FieldValue.serverTimestamp() });
    throw e;
  }
  return vueCollectePour(id, a.c.uid);
});

/** Le trésorier clôt la collecte : plus de contributions ; les retraits restent possibles jusqu'à 0. */
export const clientCloturerCollecte = appel(async (req) => {
  const id = exigerCollecteId(req.data?.collecte_id);
  const a = await lireClientActif(req);
  const c = await collecteDuClient(id, a);
  if (c.tresorier.uid !== a.c.uid) throw new HttpsError('permission-denied', 'Seul le trésorier clôt la collecte.');
  if (c.statut !== 'OUVERTE') throw new ErreurCollecte('Cette collecte est déjà close.');
  const db = getFirestore();
  const enCours = await db.collection(`collectes/${id}/retraits`).where('statut', 'in', ['DEMANDE', 'VALIDE_TRESORIER', 'VALIDE']).limit(1).get();
  if (!enCours.empty) throw new ErreurCollecte('Un retrait attend sa validation : attendez la décision avant de clore.');
  const [solde, contribs] = await Promise.all([soldeCollecte(await registre(), a.emfId, id), db.collection(`collectes/${id}/contributions`).limit(1).get()]);
  const statut = contribs.empty ? 'ANNULEE' : solde === 0 ? 'SOLDEE' : 'CLOTUREE';
  await db.doc(`collectes/${id}`).update({ statut, cloturee_le: FieldValue.serverTimestamp(), updated_at: FieldValue.serverTimestamp() });
  await journalArgent(a, 'CLIENT_COLLECTE_CLOSE', id, { statut, solde }, 'COLLECTE');
  for (const uid of c.membres_uids.filter((u) => u !== a.c.uid)) await notifierCollecte(uid, 'COLLECTE_CLOSE', id, c, c.tresorier.nom);
  return vueCollectePour(id, a.c.uid);
});

/** Exécute dans le registre financier une demande à double validation dès qu'elle est approuvée. */
export const onValidationApprouvee = onDocumentUpdated('validations/{validationId}', async (event) => {
  const avant = event.data?.before.data();
  const apres = event.data?.after.data();
  // Retrait de collecte refusé par l'établissement : le trésorier est prévenu.
  const objetRetrait = apres?.objet as { collecte_id?: string; collecte_titre?: string; retrait_id?: string; beneficiaire_uid?: string } | undefined;
  if (apres?.type === 'RETRAIT_COLLECTE' && apres.statut === 'REJETEE' && avant?.statut !== 'REJETEE' && objetRetrait?.collecte_id && objetRetrait.beneficiaire_uid) {
    await notifierCollecte(objetRetrait.beneficiaire_uid, 'COLLECTE_RETRAIT_REFUSE', objetRetrait.collecte_id, { titre: objetRetrait.collecte_titre ?? 'votre collecte' }, undefined,
      cleNotification('COLLECTE_RETRAIT_REFUSE', objetRetrait.retrait_id ?? event.params.validationId, null, objetRetrait.beneficiaire_uid));
    return;
  }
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
    // Retrait de collecte demandé depuis l'application : payé, visible aussitôt par les membres.
    const objet = apres.objet as { collecte_id?: string; retrait_id?: string } | undefined;
    if (type === 'RETRAIT_COLLECTE' && objet?.collecte_id && objet.retrait_id) {
      await db.doc(`collectes/${objet.collecte_id}/retraits/${objet.retrait_id}`).update({ statut: 'EXECUTE', operation_id: res.operation_id, maj_le: FieldValue.serverTimestamp() });
      if (objetRetrait?.beneficiaire_uid) {
        await notifierCollecte(objetRetrait.beneficiaire_uid, 'COLLECTE_RETRAIT_PAYE', objet.collecte_id, { titre: objetRetrait.collecte_titre ?? 'votre collecte' }, undefined,
          cleNotification('COLLECTE_RETRAIT_PAYE', objet.retrait_id, null, objetRetrait.beneficiaire_uid));
      }
    }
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
/**
 * Tontines en cours, chaque nuit : retards couverts, tours versés, fins de cycle [TON-04, RG-06],
 * prélèvements automatiques et retards répétés (décision du 24/12/2026), rappels.
 */
export const tontinesNuit = onMessagePublished(SUJET_LBC_NUIT, async () => {
  if (!registreConfigure()) return;
  const enCours = await getFirestore().collection('tontines').where('statut', '==', 'EN_COURS').get();
  const jour = aujourdhuiBrazzaville();
  for (const d of enCours.docs) {
    try {
      let { t, paiements } = await avancerTontine(d.id);
      if (t.statut !== 'EN_COURS' || !t.date_debut) continue;
      // Prélèvements automatiques du jour, puis le cycle avance (un tour peut être devenu complet).
      if (await prelevementsTontine(d.id, t, paiements)) ({ t, paiements } = await avancerTontine(d.id));
      if (t.statut !== 'EN_COURS') continue;
      const etat = etatCycle(parametresMoteur(t), paiements, jour);
      await signalerRetards(d.id, t, etat);
      // Rappels : la veille du tour (ou du prélèvement), puis le dernier jour du délai de grâce.
      const rotation = t.membres.filter((m) => m.statut === 'ACTIF').map((m) => m.uid);
      for (const r of rappelsCotisation(etat, rotation, jour, t.prelevement_auto_uids ?? [])) {
        await notifierTontine(r.uid, r.type, d.id, t, { tour: r.cotisation.tour }, cleNotification(r.type, d.id, r.cotisation.tour, r.uid));
      }
    } catch (e) {
      console.error('Tontine non avancée', d.id, e);
    }
  }
});

export const coffresDeblocagesNuit = onMessagePublished(SUJET_LBC_NUIT, async () => {
  if (!registreConfigure()) return;
  const n = await executerDeblocagesEchus(await registre(), { maintenant: new Date() });
  if (n) console.log(`Déblocages de coffres exécutés : ${n}`);
});

/** Intérêts des coffres bloqués, chaque nuit : périodes terminées (mois écoulé, date de déblocage) [COF-06]. */
export const coffresInteretsNuit = onMessagePublished(SUJET_LBC_NUIT, async () => {
  if (!registreConfigure()) return;
  const verses = await executerInteretsDus(await registre(), { aujourdhui: aujourdhuiBrazzaville() });
  await notifierInterets(verses);
  if (verses.length) console.log(`Intérêts de coffres versés : ${verses.length}`);
});

/**
 * Chaque nuit : le relevé du mois qui vient de se terminer est établi et gardé pour chaque compte
 * d'épargne ouvert avant la fin du mois, et le client est prévenu (une fois). Les comptes déjà
 * traités sont passés : la tâche peut tourner plusieurs nuits de suite sans rien refaire.
 */
export const relevesMensuelsNuit = onMessagePublished({ topic: SUJET_LBC_NUIT, timeoutSeconds: 540, memory: '512MiB' }, async () => {
  if (!registreConfigure() || !(await releveOuvert())) return;
  const maintenant = new Date();
  const periode = moisPrecedent(maintenant);
  const { fin } = bornesMois(periode);
  const pool = await registre();
  const comptes = await pool.query<Compte & { ouvert_le: Date }>(
    `SELECT * FROM comptes WHERE type = 'EPARGNE_CLIENT' AND statut <> 'CLOTURE' AND ouvert_le < $1 ORDER BY id`,
    [fin],
  );
  let envoyes = 0;
  for (const compte of comptes.rows) {
    if (!ouvertAvantFin(new Date(compte.ouvert_le), periode)) continue;
    try {
      if ((await copieReleveRef(compte.id, periode).get()).exists) continue;
      const fiche = (await getFirestore().doc(`utilisateurs/${compte.titulaire_id}`).get()).data();
      if (!fiche || fiche.statut === 'CLOTURE') continue;
      const { nouveau } = await releveGarde({ emfId: compte.emf_id, compte, fiche, periode, maintenant });
      if (nouveau) {
        await notifier(compte.titulaire_id, notificationReleve(periode), `RELEVE_DISPONIBLE-${compte.id}-${periode}`);
        envoyes++;
      }
    } catch (e) {
      console.error('Relevé mensuel non établi', compte.id, periode, e);
    }
  }
  if (envoyes) console.log(`Relevés de ${periode} établis et annoncés : ${envoyes}`);
});

/**
 * Décision de l'EMF sur un dossier d'identité : le client est prévenu tout de suite (validée, à
 * compléter ou refusée, avec le motif choisi par l'agent) [KYC-05]. Un refus posé par le serveur
 * à la suppression du compte n'est pas annoncé.
 */
export const onDossierKycDecide = onDocumentUpdated('dossiers_kyc/{dossierId}', async (event) => {
  const avant = event.data?.before.data();
  const apres = event.data?.after.data();
  if (!avant || !apres || avant.statut !== 'SOUMIS' || typeof apres.utilisateur_id !== 'string') return;
  const decision = apres.statut as DecisionKyc;
  if (!['VALIDE', 'REFUSE', 'A_COMPLETER'].includes(decision)) return;
  if (decision === 'REFUSE' && /supprim/i.test(String(apres.motif ?? ''))) return;
  await notifier(
    apres.utilisateur_id,
    notificationDecisionKyc({ dossierId: event.params.dossierId, decision, motif: apres.motif, niveau: Number(apres.niveau_demande ?? 2) }),
    `KYC_DECISION-${event.params.dossierId}`,
  );
});

/**
 * Chaque nuit : rappel aux clients dont le dossier est à compléter, ou refusé pour une raison
 * corrigible, et qui n'ont rien renvoyé — 3 jours puis 7 jours après la décision, pas au-delà.
 */
export const kycRappelsNuit = onMessagePublished(SUJET_LBC_NUIT, async () => {
  const db = getFirestore();
  const aujourdhui = aujourdhuiBrazzaville();
  const depuis = new Date(Date.now() - (RAPPELS_KYC_JOURS_MAX + 1) * 86_400_000);
  // Un seul critère (la date de décision) : pas d'index composé à créer ; le reste est filtré ici.
  const snap = await db.collection('dossiers_kyc').where('revu_le', '>=', Timestamp.fromDate(depuis)).get();
  const aRelancer = snap.docs.filter((d) => d.data().statut === 'A_COMPLETER' || d.data().statut === 'REFUSE');
  let envoyes = 0;
  for (const d of aRelancer) {
    const x = d.data();
    const uid = x.utilisateur_id;
    if (typeof uid !== 'string' || !(x.revu_le instanceof Timestamp)) continue;
    try {
      const [fiche, siens] = await Promise.all([
        db.doc(`utilisateurs/${uid}`).get(),
        db.collection('dossiers_kyc').where('utilisateur_id', '==', uid).get(),
      ]);
      const soumis = (x.soumis_le as Timestamp | undefined)?.toMillis() ?? 0;
      const etape = rappelKycDu({
        statut: x.statut,
        motif: x.motif,
        revuLe: dateBrazzaville(x.revu_le.toDate()),
        aujourdhui,
        dossierPlusRecent: siens.docs.some((o) => o.id !== d.id && ((o.data().soumis_le as Timestamp | undefined)?.toMillis() ?? 0) > soumis),
        niveauActuel: Number(fiche.data()?.niveau_kyc ?? 0),
        niveauDemande: Number(x.niveau_demande ?? 2),
        statutClient: fiche.data()?.statut,
      });
      if (!etape || !fiche.exists) continue;
      await notifier(uid, notificationRappelKyc({ dossierId: d.id, motif: x.motif, etape }), `KYC_RAPPEL-${d.id}-${etape}`);
      envoyes++;
    } catch (e) {
      console.error('Rappel KYC non envoyé', d.id, e);
    }
  }
  if (envoyes) console.log(`Rappels KYC examinés : ${aRelancer.length}, envoyés ou déjà partis : ${envoyes}`);
});

/** Versements programmés vers les coffres, chaque nuit [COF-02]. */
export const coffresVersementsNuit = onMessagePublished(SUJET_LBC_NUIT, async () => {
  if (!registreConfigure()) return;
  const v = await executerVersementsDus();
  // Puis les rappels de la veille, sur les soldes à jour des versements du jour.
  const prevenus = await prevenirVersementsDeDemain();
  console.log(`Versements programmés examinés : ${v.size}, rappels de la veille : ${prevenus}`);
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
