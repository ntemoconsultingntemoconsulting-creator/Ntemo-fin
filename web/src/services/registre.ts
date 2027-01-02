import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase/config';

/**
 * Accès au registre financier (PostgreSQL) par les Cloud Functions. Le site ne lit jamais la base
 * directement : le serveur vérifie le rôle et l'EMF de la personne connectée, puis ne renvoie que
 * son périmètre (numéros mobile money masqués pour le personnel NTÊMO).
 */

export type StatutOperation = 'INITIEE' | 'EN_ATTENTE_OPERATEUR' | 'REUSSIE' | 'ECHOUEE' | 'ANNULEE';

export const LIBELLES_STATUT_OPERATION: Record<StatutOperation, string> = {
  INITIEE: 'Initiée',
  EN_ATTENTE_OPERATEUR: 'En attente de l’opérateur',
  REUSSIE: 'Réussie',
  ECHOUEE: 'Échouée',
  ANNULEE: 'Annulée',
};

export const LIBELLES_TYPE_OPERATION: Record<string, string> = {
  DEPOT_MM: 'Dépôt mobile money',
  RETRAIT_MM: 'Retrait mobile money',
  RESERVATION_RETRAIT: 'Réservation (retrait)',
  LIBERATION_RESERVATION: 'Libération de réservation',
  DEPOT_ESPECES: 'Dépôt en espèces',
  ALIMENTATION_COFFRE: 'Alimentation d’un coffre',
  DEBLOCAGE_COFFRE: 'Déblocage d’un coffre',
  RETRAIT_ANTICIPE_COFFRE: 'Retrait anticipé d’un coffre',
  INTERETS_COFFRE: 'Intérêts d’un coffre bloqué',
  COTISATION_TONTINE: 'Cotisation de tontine',
  VERSEMENT_TOUR: 'Versement du tour',
  DEPOT_GARANTIE: 'Dépôt de garantie',
  RESTITUTION_GARANTIE: 'Restitution de garantie',
  MOBILISATION_GARANTIE: 'Mobilisation de garantie',
  PENALITE: 'Pénalité',
  CONTRIBUTION_COLLECTE: 'Contribution à une collecte',
  RETRAIT_COLLECTE: 'Retrait d’une collecte',
  PAIEMENT_ABONNEMENT: 'Paiement d’abonnement',
  TRANSFERT_INTERNE: 'Transfert interne',
  REMONTEE_BANQUE: 'Remontée vers la banque',
  REAPPRO_MARCHAND: 'Réapprovisionnement marchand',
};

export const LIBELLES_TYPE_COMPTE: Record<string, string> = {
  EPARGNE_CLIENT: 'Épargne',
  COFFRE: 'Coffre',
  GROUPE_TONTINE: 'Tontine',
  GARANTIE_TONTINE: 'Garantie de tontine',
  GROUPE_COLLECTE: 'Collecte',
  GROUPE_COMMUNAUTE: 'Communauté',
  ATTENTE_RETRAIT: 'Retraits en cours',
  MARCHAND_MTN: 'Compte marchand MTN',
  MARCHAND_AIRTEL: 'Compte marchand Airtel',
  BANQUE_EMF: 'Banque',
  CAISSE_AGENT: 'Caisse d’agent',
  PRODUITS_EMF: 'Produits (frais perçus)',
  CHARGES_EMF: 'Charges (intérêts versés)',
};

export const LIBELLES_CONFIRMATION: Record<string, string> = {
  CREDITE: 'Crédité',
  PAYE: 'Payé',
  ECHEC_ENREGISTRE: 'Échec enregistré',
  DEJA_TRAITE: 'Déjà traitée',
  DEJA_TERMINEE: 'Opération déjà terminée',
  SIGNATURE_INVALIDE: 'Signature invalide',
  OPERATION_INCONNUE: 'Opération inconnue',
  OPERATEUR_INCOHERENT: 'Opérateur incohérent',
  MONTANT_DIFFERENT: 'Montant différent',
};

export interface CompteRegistre {
  id: string;
  type: string;
  titulaire_type: string;
  titulaire_id: string;
  compte_parent_id: string | null;
  ref_core_banking: string | null;
  solde: number;
  statut: string;
  ouvert_le: string;
  derniere_ecriture: string | null;
}

export interface ComptesEmf {
  comptes: CompteRegistre[];
  totaux: { encours_clients: number; tresorerie: number; produits: number; charges?: number };
}

export interface OperationRegistre {
  id: string;
  reference_unique: string;
  emf_id: string;
  type: string;
  statut: StatutOperation;
  montant: number;
  frais: number;
  canal: string;
  initiateur_type: string;
  initiateur_id: string;
  operateur: 'MTN' | 'AIRTEL' | null;
  numero_mobile_money: string | null;
  ref_operateur: string | null;
  contexte_type: string | null;
  contexte_id: string | null;
  operation_parente_id: string | null;
  motif_echec: string | null;
  initiee_le: string;
  terminee_le: string | null;
  titulaire_type: string | null;
  titulaire_id: string | null;
}

export interface FiltresOperations {
  emfId?: string | null;
  statut?: StatutOperation | null;
  type?: string | null;
  du?: string | null;
  au?: string | null;
  recherche?: string | null;
  titulaireId?: string | null;
  limite?: number;
  apres?: string | null;
}

export interface DetailOperation {
  operation: OperationRegistre;
  mouvements: { rang: number; compte_id: string; type_compte: string; titulaire_type: string; titulaire_id: string; sens: 'DEBIT' | 'CREDIT'; montant: number }[];
  ecritures: { id: number; compte_id: string; type_compte: string; sens: 'DEBIT' | 'CREDIT'; montant: number; solde_apres: number; cree_le: string }[];
  confirmations: { operateur: string; ref_externe: string; statut_operateur: string; montant: number | null; signature_valide: boolean; resultat: string; recu_le: string }[];
  liees: OperationRegistre[];
}

export interface Supervision {
  periode: { du: string; au: string };
  parEmf: { emf_id: string; reussies: number; echouees: number; en_attente: number; volume_depots: number; volume_retraits: number; frais: number }[];
  parJour: { jour: string; volume: number; nombre: number }[];
  echecs: { motif: string; nombre: number }[];
  attentesAnormales: OperationRegistre[];
  confirmationsSuspectes: { operateur: string; ref_externe: string; resultat: string; montant: number | null; emf_id: string | null; recu_le: string }[];
  integrite: { compte_id: string; emf_id: string; solde: number; recalcule: number }[];
}

async function appeler<E, S>(nom: string, donnees: E): Promise<S> {
  if (!functions) throw new Error('Firebase non configuré');
  const r = await httpsCallable<E, S>(functions, nom)(donnees);
  return r.data;
}

export const lireComptes = (emfId?: string) => appeler<{ emfId?: string }, ComptesEmf>('registreComptes', { emfId });
export const lireOperations = (f: FiltresOperations) =>
  appeler<FiltresOperations, { operations: OperationRegistre[]; suite: boolean }>('registreOperations', f);
export const lireOperation = (id: string) => appeler<{ id: string }, DetailOperation>('registreOperation', { id });
export const lireSupervision = (du: string, au: string, emfId?: string | null) =>
  appeler<{ du: string; au: string; emfId?: string | null }, Supervision>('registreSupervision', { du, au, emfId });

/** Message lisible pour une erreur d'appel (refus de droits, registre indisponible…). */
export function messageErreurRegistre(e: unknown): string {
  const code = (e as { code?: string }).code ?? '';
  // Le SDK Firebase ajoute parfois le statut HTTP (« … [400] ») : sans intérêt pour l'utilisateur.
  const message = ((e as { message?: string }).message ?? '').replace(/\s*\[\d{3}\]$/, '');
  if (code.endsWith('permission-denied') || code.endsWith('unauthenticated')) return message || 'Accès refusé.';
  if (code.endsWith('not-found')) return 'Opération introuvable.';
  if (code.endsWith('invalid-argument') || code.endsWith('failed-precondition') || code.endsWith('already-exists')) return message || 'Demande invalide.';
  return 'Le registre financier ne répond pas. Réessayez dans un instant.';
}

/** « 2026-11-29T14:05:00 » (heure de Brazzaville, renvoyée par le serveur) → « 29/11/2026 14:05 ». */
export function dateHeureRegistre(s: string | null): string {
  if (!s) return '—';
  return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} ${s.slice(11, 16)}`;
}

// ---------------------------------------------------------------- Rapprochement et trésorerie [EMF-04, EMF-10, RG-04]

export type StatutRapprochement = 'EN_COURS' | 'ECARTS' | 'JUSTIFIE' | 'CLOTURE';
export type TypeEcart = 'MANQUANT_PLATEFORME' | 'MANQUANT_OPERATEUR' | 'MONTANT_DIFFERENT' | 'DOUBLON';

export const LIBELLES_TYPE_ECART: Record<TypeEcart, string> = {
  MANQUANT_PLATEFORME: 'Absent du registre',
  MANQUANT_OPERATEUR: 'Absent du relevé',
  MONTANT_DIFFERENT: 'Montant différent',
  DOUBLON: 'Doublon au relevé',
};

export interface JourneeResume {
  journee: string;
  operations: number;
  statut: StatutRapprochement | null;
  ecarts_ouverts: number;
}

export interface EcartRapprochement {
  id: number;
  operateur: 'MTN' | 'AIRTEL';
  type_ecart: TypeEcart;
  operation_id: string | null;
  ref_operateur: string | null;
  montant_plateforme: number | null;
  montant_operateur: number | null;
  detail: string;
  justification: string | null;
  resolu_par_nom: string | null;
  resolu_le: string | null;
}

export interface TotauxOperateur {
  plateforme: { nombre: number; entrees: number; sorties: number };
  releve: { nombre: number; entrees: number; sorties: number } | null;
}

export interface EtatJournee {
  journee: string;
  rapprochement: {
    statut: StatutRapprochement;
    releve_mtn_importe_le: string | null;
    releve_airtel_importe_le: string | null;
    solde_constate_mtn: number | null;
    solde_constate_airtel: number | null;
    solde_constate_banque: number | null;
    encours_clients: number | null;
    cloture_par_nom: string | null;
    cloture_le: string | null;
  } | null;
  operateurs: Record<'MTN' | 'AIRTEL', TotauxOperateur>;
  ecarts: EcartRapprochement[];
  enAttente: number;
  blocages: string[];
}

export interface Tresorerie {
  registre: { mtn: number; airtel: number; banque: number; encours_clients: number };
  clotures: {
    journee: string;
    solde_constate_mtn: number;
    solde_constate_airtel: number;
    solde_constate_banque: number | null;
    encours_clients: number;
    taux_couverture: number | null;
  }[];
}

export const lireJournees = (du: string, au: string, emfId?: string) =>
  appeler<{ du: string; au: string; emfId?: string }, JourneeResume[]>('rapprochementJournees', { du, au, emfId });
export const lireJournee = (journee: string, emfId?: string) =>
  appeler<{ journee: string; emfId?: string }, EtatJournee>('rapprochementJournee', { journee, emfId });
export const importerReleve = (journee: string, operateur: 'MTN' | 'AIRTEL', lignes: { ref_operateur: string; sens: string; montant: number; horodatage: string }[]) =>
  appeler<unknown, { lignes: number; ecarts: number; statut: StatutRapprochement }>('rapprochementImporter', { journee, operateur, lignes });
export const justifierEcart = (ecartId: number, justification: string) =>
  appeler<unknown, { journee: string; statut: StatutRapprochement }>('rapprochementJustifier', { ecartId, justification });
export const cloturerJournee = (journee: string, soldes: { mtn: number; airtel: number; banque: number | null }) =>
  appeler<unknown, { encours_clients: number; taux_couverture: number | null }>('rapprochementCloturer', { journee, soldes });
export const lireTresorerie = (emfId?: string) => appeler<{ emfId?: string }, Tresorerie>('tresorerieEmf', { emfId });

export interface SyntheseRapprochementEmf {
  emf_id: string;
  jours_activite: number;
  clotures: number;
  en_cours: number;
  ecarts_ouverts: number;
  derniere_cloture: string | null;
  dernier_taux_couverture: number | null;
}

export const lireSyntheseRapprochements = (du: string, au: string) =>
  appeler<{ du: string; au: string }, SyntheseRapprochementEmf[]>('rapprochementSynthese', { du, au });

// ---------------------------------------------------------------- Guichet de l'EMF [EMF-02, CPT-04, KYC-07]

export type ApercuGuichet =
  | { possible: false; message: string }
  | { possible: true; frais: number; payeur: 'CLIENT' | 'NTEMO' | 'EMF'; fraisClient: number; credit: number };

export interface ResultatDepotGuichet {
  operationId: string;
  statut: StatutOperation;
  frais: number;
  credit: number;
  deja: boolean;
}

/** Frais calculés par le serveur selon la grille de l'EMF, avant validation du dépôt. */
export const apercuDepotGuichet = (montant: number) => appeler<{ montant: number }, ApercuGuichet>('guichetApercu', { montant });

/**
 * Dépôt en espèces encaissé au guichet. `reference` est fixée à l'ouverture du formulaire :
 * un double clic ou une nouvelle tentative après une coupure ne crédite qu'une fois.
 */
export const deposerAuGuichet = (p: { reference: string; compteId: string; montant: number; note?: string }) =>
  appeler<typeof p, ResultatDepotGuichet>('guichetDeposer', p);

// ---------------------------------------------------------------- Indicateurs financiers [ADM-05, § 1.3]

export interface IndicateursMoisEmf {
  mois: string;
  emf_id: string;
  operations: number;
  entrees: number;
  sorties: number;
  cotisations: number;
  frais: number;
  clients_actifs: number;
  revenus_ht: number;
}

export interface IndicateursFinanciers {
  mois: string[];
  parMoisEmf: IndicateursMoisEmf[];
  actifsParMois: { mois: string; clients_actifs: number }[];
  encours: { emf_id: string; encours: number; comptes_epargne: number }[];
}

/** `nbMois` mois civils (1 à 12) se terminant par `mois` (AAAA-MM), calculés par le serveur sur le registre. */
export const lireIndicateurs = (mois: string, emfId?: string | null, nbMois = 6, du: string | null = null, au: string | null = null) =>
  appeler<{ mois: string; emfId?: string | null; nbMois: number; du: string | null; au: string | null }, IndicateursFinanciers>('registreIndicateurs', { mois, emfId, nbMois, du, au });
