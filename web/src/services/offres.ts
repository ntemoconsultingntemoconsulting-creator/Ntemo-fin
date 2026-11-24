/**
 * Offres d'abonnement [FAC-01] et ce qu'elles autorisent. Sans dépendance : testé dans offres.test.ts.
 * Les droits sont des réglages : on peut les ajuster pendant le pilote sans redéveloppement.
 */

export type ValeurDroit = boolean | number | null;

export interface DefinitionDroit {
  code: string;
  libelle: string;
  /** booleen : oui/non. limite : nombre maximum, 0 = interdit, null = illimité. */
  type: 'booleen' | 'limite';
  groupe: 'Épargne' | 'Tontines et cotisations' | 'Services' | 'Communautés';
}

export const CATALOGUE_DROITS: readonly DefinitionDroit[] = [
  { code: 'COFFRES_MAX', libelle: 'Coffres d’épargne', type: 'limite', groupe: 'Épargne' },
  { code: 'PARTICIPER_TONTINE', libelle: 'Participer à une tontine', type: 'booleen', groupe: 'Tontines et cotisations' },
  { code: 'PARTICIPER_COLLECTE', libelle: 'Participer à une cotisation', type: 'booleen', groupe: 'Tontines et cotisations' },
  { code: 'CREER_TONTINE_MAX', libelle: 'Tontines créées', type: 'limite', groupe: 'Tontines et cotisations' },
  { code: 'RAPPELS_AUTO_MEMBRES', libelle: 'Rappels automatiques aux membres', type: 'booleen', groupe: 'Tontines et cotisations' },
  { code: 'RELEVES_TELECHARGEABLES', libelle: 'Relevés téléchargeables', type: 'booleen', groupe: 'Services' },
  { code: 'STATS_AVANCEES', libelle: 'Statistiques et objectifs avancés', type: 'booleen', groupe: 'Services' },
  { code: 'SUPPORT_PRIORITAIRE', libelle: 'Service client prioritaire', type: 'booleen', groupe: 'Services' },
  { code: 'ESPACE_COMMUNAUTE', libelle: 'Espace communauté (église, association…)', type: 'booleen', groupe: 'Communautés' },
  { code: 'GESTION_MEMBRES', libelle: 'Gestion des membres et des collectes', type: 'booleen', groupe: 'Communautés' },
  { code: 'RAPPORTS_BUREAU', libelle: 'Rapports pour le bureau et les membres', type: 'booleen', groupe: 'Communautés' },
  { code: 'RESPONSABLES_MULTIPLES', libelle: 'Plusieurs responsables avec validation', type: 'booleen', groupe: 'Communautés' },
];

export type Droits = Record<string, ValeurDroit>;

export interface Offre {
  code: string;
  nom: string;
  description: string;
  prix_mensuel_ht: number;
  cible: 'PARTICULIER' | 'COMMUNAUTE';
  actif: boolean;
  ordre: number;
  droits: Droits;
}

/** TVA congolaise : 18 % majorée des centimes additionnels (5 % de 18 %), soit 18,9 %. */
export const TAUX_TVA_PAR_DEFAUT = 0.189;

/** Montant TTC arrondi au franc. */
export function prixTtc(ht: number, tauxTva: number): number {
  return Math.round(ht * (1 + tauxTva));
}

/** Montant HT correspondant à un prix TTC voulu (utile si le prix affiché doit être rond). */
export function prixHtDepuisTtc(ttc: number, tauxTva: number): number {
  return Math.round(ttc / (1 + tauxTva));
}

/** Texte lisible d'un droit : « Oui », « Non », « 3 », « Illimité ». */
export function decrireDroit(def: DefinitionDroit, valeur: ValeurDroit | undefined): string {
  if (def.type === 'booleen') return valeur === true ? 'Oui' : 'Non';
  if (valeur === null) return 'Illimité';
  if (typeof valeur !== 'number' || valeur === 0) return 'Non';
  return String(valeur);
}

/** Le droit est-il accordé (quelle que soit la limite) ? */
export function droitAccorde(def: DefinitionDroit, valeur: ValeurDroit | undefined): boolean {
  return def.type === 'booleen' ? valeur === true : valeur === null || (typeof valeur === 'number' && valeur > 0);
}

/**
 * Offres reprises de la présentation (diapo 15). Les limites chiffrées (3 et 10 coffres, 3 tontines)
 * sont des PROPOSITIONS : la présentation dit seulement que Premium est « illimité ».
 * Communautés est inactive tant que son prix n'est pas fixé (« forfait à tester »).
 */
export const OFFRES_PRESENTATION: readonly Offre[] = [
  {
    code: 'GRATUIT',
    nom: 'Gratuit',
    description: 'Coffres d’épargne par objectif, participation aux tontines et cotisations, historique et notifications.',
    prix_mensuel_ht: 0,
    cible: 'PARTICULIER',
    actif: true,
    ordre: 1,
    droits: { COFFRES_MAX: 3, PARTICIPER_TONTINE: true, PARTICIPER_COLLECTE: true, CREER_TONTINE_MAX: 0 },
  },
  {
    code: 'STANDARD',
    nom: 'Standard',
    description: 'Tout le Gratuit, plus la création et la gestion de ses propres tontines.',
    prix_mensuel_ht: 1000,
    cible: 'PARTICULIER',
    actif: true,
    ordre: 2,
    droits: {
      COFFRES_MAX: 10,
      PARTICIPER_TONTINE: true,
      PARTICIPER_COLLECTE: true,
      CREER_TONTINE_MAX: 3,
      RAPPELS_AUTO_MEMBRES: true,
      RELEVES_TELECHARGEABLES: true,
    },
  },
  {
    code: 'PREMIUM',
    nom: 'Premium',
    description: 'Tout le Standard, tontines et coffres illimités, statistiques avancées, service client prioritaire.',
    prix_mensuel_ht: 2000,
    cible: 'PARTICULIER',
    actif: true,
    ordre: 3,
    droits: {
      COFFRES_MAX: null,
      PARTICIPER_TONTINE: true,
      PARTICIPER_COLLECTE: true,
      CREER_TONTINE_MAX: null,
      RAPPELS_AUTO_MEMBRES: true,
      RELEVES_TELECHARGEABLES: true,
      STATS_AVANCEES: true,
      SUPPORT_PRIORITAIRE: true,
    },
  },
  {
    code: 'COMMUNAUTES',
    nom: 'Communautés',
    description: 'Pour églises, associations et mutuelles : gestion des membres et des collectes, rapports, plusieurs responsables.',
    prix_mensuel_ht: 0,
    cible: 'COMMUNAUTE',
    actif: false,
    ordre: 4,
    droits: {
      PARTICIPER_COLLECTE: true,
      ESPACE_COMMUNAUTE: true,
      GESTION_MEMBRES: true,
      RAPPORTS_BUREAU: true,
      RESPONSABLES_MULTIPLES: true,
    },
  },
];
