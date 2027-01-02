/**
 * Règles de l'argent du client dans l'application mobile : dépôts et retraits mobile money,
 * historique. Aucune dépendance Firebase ni PostgreSQL : testable isolément.
 *
 * Choix de sécurité [LBC] : un client ne dépose et ne retire QUE depuis et vers son propre numéro,
 * celui vérifié par SMS à la connexion. L'opérateur est déduit de ce numéro.
 */
import { ErreurClient } from './clients.ts';

export type Operateur = 'MTN' | 'AIRTEL';
export type Sens = 'DEPOT' | 'RETRAIT';

/** Plus petit montant accepté (FCFA). */
export const MONTANT_MIN = 100;
/** Garde-fou technique ; les vrais plafonds sont ceux du niveau KYC fixés par l'EMF. */
export const MONTANT_MAX = 100_000_000;

/** Opérateur d'un numéro congolais : MTN (06), Airtel (05, 04) ; null pour un fixe ou un numéro étranger. */
export function operateurDuNumero(e164: string): Operateur | null {
  const m = /^\+242(0[456])\d{7}$/.exec(e164);
  if (!m) return null;
  return m[1] === '06' ? 'MTN' : 'AIRTEL';
}

export interface DemandeArgent {
  reference: string;
  montant: number;
}

/**
 * Contrôle la demande envoyée par l'application. `reference` est tirée au hasard par l'application
 * à chaque nouvelle demande : un double appui ou une coupure réseau rejoue la même référence, et le
 * registre ne crée pas deux opérations.
 */
export function validerDemandeArgent(d: Record<string, unknown>): DemandeArgent {
  if (typeof d.reference !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(d.reference)) throw new ErreurClient('Demande invalide : référence manquante.');
  const montant = d.montant;
  if (typeof montant !== 'number' || !Number.isSafeInteger(montant)) throw new ErreurClient('Montant invalide : un nombre entier de FCFA.');
  if (montant < MONTANT_MIN) throw new ErreurClient(`Le montant minimum est de ${MONTANT_MIN} FCFA.`);
  if (montant > MONTANT_MAX) throw new ErreurClient('Montant trop élevé.');
  return { reference: d.reference, montant };
}

/** Un retrait au-delà du seuil de l'EMF demande deux validations dans le portail [RG-07]. */
export function exigeDoubleValidation(montant: number, seuil: unknown): boolean {
  return typeof seuil === 'number' && seuil > 0 && montant > seuil;
}

/**
 * Mobile money disponible ? Les appels aux API MTN MoMo et Airtel Money ne sont pas encore branchés :
 * - dans l'émulateur, un simulateur joue l'opérateur (le client accepte ou refuse dans l'application) ;
 * - en ligne, dépôts et retraits restent fermés tant que l'intégration n'est pas faite, pour ne jamais
 *   laisser une opération bloquée « en attente » d'un opérateur qui ne répondra pas.
 */
export function modeMobileMoney(env: Record<string, string | undefined>): 'SIMULATEUR' | 'FERME' {
  return env.FUNCTIONS_EMULATOR === 'true' ? 'SIMULATEUR' : 'FERME';
}

/** Libellé d'une opération pour le client. */
export function libelleOperation(type: string, effet: number, coffre: string | null = null): string {
  const nom = coffre ? ` « ${coffre} »` : '';
  switch (type) {
    case 'DEPOT_MM':
      return 'Dépôt mobile money';
    case 'DEPOT_ESPECES':
      return 'Dépôt en espèces à l’agence';
    case 'RETRAIT_MM':
    case 'RESERVATION_RETRAIT':
      return 'Retrait mobile money';
    case 'ALIMENTATION_COFFRE':
      return coffre ? `Vers le coffre${nom}` : 'Vers un coffre';
    case 'DEBLOCAGE_COFFRE':
      return coffre ? `Retrait du coffre${nom}` : 'Retrait d’un coffre';
    case 'RETRAIT_ANTICIPE_COFFRE':
      return coffre ? `Déblocage anticipé du coffre${nom}` : 'Déblocage anticipé d’un coffre';
    case 'INTERETS_COFFRE':
      return coffre ? `Intérêts du coffre${nom}` : 'Intérêts d’un coffre';
    case 'COTISATION_TONTINE':
      return 'Cotisation de tontine';
    case 'VERSEMENT_TOUR':
      return 'Tour de tontine reçu';
    case 'DEPOT_GARANTIE':
      return 'Garantie de tontine';
    case 'RESTITUTION_GARANTIE':
      return 'Garantie restituée';
    case 'PENALITE':
      return 'Pénalité de retard';
    case 'CONTRIBUTION_COLLECTE':
      return 'Contribution à une collecte';
    case 'RETRAIT_COLLECTE':
      return 'Retrait d’une collecte';
    case 'PAIEMENT_ABONNEMENT':
      return 'Abonnement';
    default:
      return effet < 0 ? 'Débit' : 'Crédit';
  }
}

/** Statut d'une opération pour le client. */
export function statutClient(statut: string): 'EN_COURS' | 'REUSSIE' | 'ECHOUEE' {
  if (statut === 'REUSSIE') return 'REUSSIE';
  if (statut === 'ECHOUEE' || statut === 'ANNULEE') return 'ECHOUEE';
  return 'EN_COURS';
}
