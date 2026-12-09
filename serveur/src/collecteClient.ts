/**
 * Collectes du client [COT-01..06, RG-05, RG-07] : règles de saisie et calculs, sans accès aux bases.
 *
 * Une collecte (mariage, deuil, église…) reçoit des contributions depuis l'épargne des clients. Son
 * créateur en est le trésorier ; il désigne un validateur, client du même EMF. Un retrait est demandé
 * par le trésorier et approuvé par le validateur (deux personnes distinctes) ; au-delà du seuil de
 * double validation de l'EMF, l'EMF approuve aussi. L'argent va sur l'épargne du trésorier, moins la
 * commission de l'EMF (décision du 09/12/2026).
 */
import { createHash } from 'node:crypto';
import { ErreurCoffre } from './coffreClient.ts';

export class ErreurCollecte extends ErreurCoffre {}

export const CATEGORIES_COLLECTE = ['MARIAGE', 'DEUIL', 'EGLISE', 'ASSOCIATION', 'PROJET', 'URGENCE'] as const;
export type CategorieCollecte = (typeof CATEGORIES_COLLECTE)[number];
export type StatutCollecte = 'OUVERTE' | 'CLOTUREE' | 'SOLDEE' | 'ANNULEE';
export type StatutRetrait = 'DEMANDE' | 'VALIDE_TRESORIER' | 'VALIDE' | 'REJETE' | 'EXECUTE';

export const CONTRIBUTION_MIN = 100;
export const CONTRIBUTION_MAX = 5_000_000;
export const OBJECTIF_MIN = 1_000;
export const OBJECTIF_MAX = 1_000_000_000;
/** La date de clôture est au plus loin dans un an. */
export const JOURS_CLOTURE_MAX = 366;

export interface Responsable {
  uid: string;
  nom: string;
}

/** Document Firestore collectes/{id} (lu aussi par le portail de l'EMF). */
export interface CollecteDoc {
  emf_id: string;
  titre: string;
  description: string | null;
  categorie: CategorieCollecte;
  createur_uid: string;
  createur_nom: string;
  montant_objectif: number | null;
  date_cloture: string | null;
  /** Les contributeurs voient-ils le total collecté ? [COT-03] (les responsables le voient toujours). */
  afficher_montants: boolean;
  taux_commission: number;
  code_invitation: string;
  reference_creation: string;
  statut: StatutCollecte;
  tresorier: Responsable;
  validateur: Responsable;
  /** Trésorier, validateur et contributeurs : ceux qui voient la collecte. */
  membres_uids: string[];
}

export interface ValidationRetrait {
  uid: string;
  nom: string;
  role: 'TRESORIER' | 'VALIDATEUR';
  date: string;
}

/** Document Firestore collectes/{id}/retraits/{retraitId}. */
export interface RetraitDoc {
  /** Net versé au trésorier. */
  montant: number;
  commission: number;
  /** Prélevé sur la collecte : montant + commission. */
  montant_brut: number;
  motif: string;
  beneficiaire: string;
  beneficiaire_uid: string;
  statut: StatutRetrait;
  validations: ValidationRetrait[];
  date: string;
  reference: string;
  /** Demande à l'EMF, au-delà de son seuil de double validation. */
  validation_emf_id: string | null;
  operation_id: string | null;
  motif_rejet: string | null;
}

export interface NouvelleCollecte {
  reference: string;
  titre: string;
  description: string | null;
  categorie: CategorieCollecte;
  montant_objectif: number | null;
  date_cloture: string | null;
  afficher_montants: boolean;
  /** Numéro du validateur, au format E.164 (+242…). */
  validateur_telephone: string;
}

const REFERENCE = /^[A-Za-z0-9_-]{8,64}$/;
const JOUR = /^\d{4}-\d{2}-\d{2}$/;

const ajouterJours = (jour: string, n: number) => {
  const d = new Date(`${jour}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export function validerNouvelleCollecte(d: Record<string, unknown>, aujourdhui: string): NouvelleCollecte {
  if (typeof d.reference !== 'string' || !REFERENCE.test(d.reference)) throw new ErreurCollecte('Référence de la demande invalide.');
  const titre = typeof d.titre === 'string' ? d.titre.trim().replace(/\s+/g, ' ') : '';
  if (titre.length < 3 || titre.length > 60) throw new ErreurCollecte('Le titre de la collecte compte de 3 à 60 caractères.');
  const description = typeof d.description === 'string' && d.description.trim() ? d.description.trim() : null;
  if (description && description.length > 300) throw new ErreurCollecte('La description compte 300 caractères au plus.');
  if (!CATEGORIES_COLLECTE.includes(d.categorie as CategorieCollecte)) throw new ErreurCollecte('Catégorie inconnue.');
  let objectif: number | null = null;
  if (d.montant_objectif !== null && d.montant_objectif !== undefined) {
    const o = d.montant_objectif;
    if (typeof o !== 'number' || !Number.isSafeInteger(o) || o < OBJECTIF_MIN || o > OBJECTIF_MAX) {
      throw new ErreurCollecte(`L’objectif est un montant entier entre ${OBJECTIF_MIN.toLocaleString('fr-FR')} et ${OBJECTIF_MAX.toLocaleString('fr-FR')} FCFA.`);
    }
    objectif = o;
  }
  let cloture: string | null = null;
  if (d.date_cloture !== null && d.date_cloture !== undefined) {
    if (typeof d.date_cloture !== 'string' || !JOUR.test(d.date_cloture) || d.date_cloture <= aujourdhui || d.date_cloture > ajouterJours(aujourdhui, JOURS_CLOTURE_MAX)) {
      throw new ErreurCollecte('La date de clôture est après aujourd’hui, dans l’année.');
    }
    cloture = d.date_cloture;
  }
  const tel = typeof d.validateur_telephone === 'string' ? d.validateur_telephone.replace(/\s/g, '') : '';
  if (!/^\+242(0[456]\d{7}|22\d{7})$/.test(tel)) throw new ErreurCollecte('Indiquez le numéro du validateur (un numéro du Congo).');
  return {
    reference: d.reference,
    titre,
    description,
    categorie: d.categorie as CategorieCollecte,
    montant_objectif: objectif,
    date_cloture: cloture,
    afficher_montants: d.afficher_montants !== false,
    validateur_telephone: tel,
  };
}

/** Identifiant de la collecte, tiré de son créateur et de la référence : un double appui ne crée rien de plus. */
export function idCollecte(uid: string, reference: string): string {
  return `col-${createHash('sha256').update(`${uid}|${reference}`).digest('hex').slice(0, 16)}`;
}

/** Identifiant d'un retrait, tiré de la collecte et de la référence de la demande. */
export function idRetrait(collecteId: string, reference: string): string {
  return `ret-${createHash('sha256').update(`${collecteId}|${reference}`).digest('hex').slice(0, 16)}`;
}

export function exigerMontantContribution(v: unknown): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < CONTRIBUTION_MIN || v > CONTRIBUTION_MAX) {
    throw new ErreurCollecte(`Le montant est un entier entre ${CONTRIBUTION_MIN} et ${CONTRIBUTION_MAX.toLocaleString('fr-FR')} FCFA.`);
  }
  return v;
}

/** Commission de l'EMF sur un retrait [RG-05], arrondie au franc. */
export function commissionRetrait(montant: number, taux: number): number {
  return Math.round((montant * taux) / 100);
}

/** La collecte accepte-t-elle encore des contributions ? */
export function collecteOuverte(c: Pick<CollecteDoc, 'statut' | 'date_cloture'>, aujourdhui: string): boolean {
  return c.statut === 'OUVERTE' && (c.date_cloture === null || aujourdhui <= c.date_cloture);
}

/** Un retrait est en cours tant qu'il n'est ni rejeté ni payé. */
export const retraitEnCours = (r: Pick<RetraitDoc, 'statut'>) => r.statut === 'DEMANDE' || r.statut === 'VALIDE_TRESORIER' || r.statut === 'VALIDE';
