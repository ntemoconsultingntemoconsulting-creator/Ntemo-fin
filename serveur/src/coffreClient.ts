/**
 * Règles des coffres vues par le client [COF-01..04, RG-08], sans Firebase ni base :
 * validation d'une création, état bloqué ou libre, frais de déblocage anticipé.
 */
import { MONTANT_MAX, MONTANT_MIN } from './argentClient.ts';

export const CATEGORIES_COFFRE = ['MAISON', 'ETUDES', 'VEHICULE', 'VOYAGE', 'URGENCE', 'COMMERCE', 'FETE', 'AUTRE'] as const;
export type CategorieCoffre = (typeof CATEGORIES_COFFRE)[number];

/** Nombre de coffres de l'offre Gratuit si l'offre n'est pas trouvée (proposition de la présentation). */
export const COFFRES_MAX_PAR_DEFAUT = 3;
/** Une date de déblocage au plus 10 ans plus tard. */
const ANNEES_MAX = 10;

export class ErreurCoffre extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ErreurCoffre';
  }
}

const REFERENCE = /^[A-Za-z0-9_-]{8,64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Date du jour à Brazzaville (UTC+1, sans heure d'été), au format AAAA-MM-JJ. */
export function dateBrazzaville(instant: Date): string {
  return new Date(instant.getTime() + 3_600_000).toISOString().slice(0, 10);
}

function dateValide(s: string): boolean {
  if (!DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function ajouterAnnees(jour: string, n: number): string {
  const d = new Date(`${jour}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + n);
  return d.toISOString().slice(0, 10);
}

export function exigerReference(v: unknown): string {
  if (typeof v !== 'string' || !REFERENCE.test(v)) throw new ErreurCoffre('Référence de la demande invalide.');
  return v;
}

export function exigerMontant(v: unknown): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < MONTANT_MIN || v > MONTANT_MAX) {
    throw new ErreurCoffre(`Le montant doit être un nombre entier entre ${MONTANT_MIN} et ${MONTANT_MAX} FCFA.`);
  }
  return v;
}

export interface NouveauCoffre {
  reference: string;
  nom: string;
  categorie: CategorieCoffre;
  objectif: number | null;
  date_cible: string | null;
  bloque: boolean;
}

/** Contrôle une demande de création ; `aujourdhui` = date du jour à Brazzaville. */
export function validerNouveauCoffre(d: Record<string, unknown>, aujourdhui: string): NouveauCoffre {
  const reference = exigerReference(d.reference);
  const nom = typeof d.nom === 'string' ? d.nom.trim().replace(/\s+/g, ' ') : '';
  if (nom.length < 2 || nom.length > 40) throw new ErreurCoffre('Le nom du coffre compte de 2 à 40 caractères.');
  if (!CATEGORIES_COFFRE.includes(d.categorie as CategorieCoffre)) throw new ErreurCoffre('Catégorie de coffre inconnue.');
  let objectif: number | null = null;
  if (d.objectif !== null && d.objectif !== undefined) {
    if (typeof d.objectif !== 'number' || !Number.isSafeInteger(d.objectif) || d.objectif < 1000 || d.objectif > 1_000_000_000) {
      throw new ErreurCoffre('L’objectif doit être un montant entier entre 1 000 et 1 000 000 000 FCFA.');
    }
    objectif = d.objectif;
  }
  let date_cible: string | null = null;
  if (d.date_cible !== null && d.date_cible !== undefined) {
    if (typeof d.date_cible !== 'string' || !dateValide(d.date_cible)) throw new ErreurCoffre('Date de déblocage invalide.');
    if (d.date_cible <= aujourdhui) throw new ErreurCoffre('La date de déblocage doit être dans le futur.');
    if (d.date_cible > ajouterAnnees(aujourdhui, ANNEES_MAX)) throw new ErreurCoffre(`La date de déblocage ne peut pas dépasser ${ANNEES_MAX} ans.`);
    date_cible = d.date_cible;
  }
  const bloque = d.bloque === true;
  if (bloque && !date_cible) throw new ErreurCoffre('Un coffre bloqué a besoin d’une date de déblocage.');
  return { reference, nom, categorie: d.categorie as CategorieCoffre, objectif, date_cible, bloque };
}

/** Un coffre est libre s'il n'est pas bloqué ou si sa date de déblocage est arrivée. */
export function coffreLibre(c: { est_bloque: boolean; date_cible: string | null }, aujourdhui: string): boolean {
  return !c.est_bloque || (c.date_cible !== null && c.date_cible <= aujourdhui);
}

/** Frais de déblocage anticipé, arrondis au franc le plus proche [RG-08]. */
export function fraisAnticipe(montant: number, pct: number): number {
  return Math.round((montant * pct) / 100);
}

export interface ParametresDeblocage {
  delai_jours: number;
  frais_pct: number;
}

/** Délai et frais de déblocage anticipé de l'EMF ; valeurs par défaut du portail si absentes. */
export function parametresDeblocage(p: unknown): ParametresDeblocage {
  const x = (p ?? {}) as Record<string, unknown>;
  const delai = Number(x.delai_retrait_anticipe_jours);
  const pct = Number(x.frais_retrait_anticipe_pct);
  return {
    delai_jours: Number.isInteger(delai) && delai >= 0 && delai <= 365 ? delai : 7,
    frais_pct: Number.isFinite(pct) && pct >= 0 && pct <= 100 ? pct : 0,
  };
}

// ---------------------------------------------------------------- Rémunération des coffres bloqués [COF-06]

/** Taux annuel maximum accepté (en %), comme dans le portail et la base. */
export const TAUX_MAX = 20;

/** Taux annuel de rémunération des coffres bloqués de l'EMF (en %), 0 s'il n'est pas réglé. */
export function tauxRemuneration(p: unknown): number {
  const v = Number(((p ?? {}) as Record<string, unknown>).taux_remuneration_coffre_bloque);
  return Number.isFinite(v) && v >= 0 && v <= TAUX_MAX ? Math.round(v * 100) / 100 : 0;
}

export function ajouterJours(jour: string, n: number): string {
  const d = new Date(`${jour}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Premier jour du mois suivant. */
export function moisSuivant(jour: string): string {
  const [a, m] = jour.split('-').map(Number);
  return m === 12 ? `${a + 1}-01-01` : `${a}-${String(m + 1).padStart(2, '0')}-01`;
}

export interface Periode {
  debut: string;
  /** Exclue : la période couvre les journées de `debut` à la veille de `fin`. */
  fin: string;
}

/**
 * Périodes d'intérêts terminées à calculer, à partir de `depuis` (inclus) : coupées au début de
 * chaque mois et à la date de déblocage. Une période n'est terminée que si sa dernière journée est
 * finie (`fin <= aujourdhui`). Les intérêts cessent à la date de déblocage.
 */
export function periodesTerminees(depuis: string, dateCible: string, aujourdhui: string): Periode[] {
  const res: Periode[] = [];
  let debut = depuis;
  while (debut < dateCible) {
    const fin = [moisSuivant(debut), dateCible].sort()[0];
    if (fin > aujourdhui) break;
    res.push({ debut, fin });
    debut = fin;
  }
  return res;
}

/** Période en cours (non terminée), ou null si les intérêts ont cessé. Sa fin est la date du versement. */
export function periodeEnCours(depuis: string, dateCible: string, aujourdhui: string): Periode | null {
  const faites = periodesTerminees(depuis, dateCible, aujourdhui);
  const debut = faites.length ? faites[faites.length - 1].fin : depuis;
  if (debut >= dateCible) return null;
  return { debut, fin: [moisSuivant(debut), dateCible].sort()[0] };
}

/** Intérêts d'une période : somme des soldes de fin de journée × taux / 365, arrondie au franc inférieur. */
export function montantInterets(nombres: number, taux: number): number {
  if (!(nombres > 0) || !(taux > 0)) return 0;
  // Calcul en centièmes de pour cent, entiers, pour éviter les arrondis des décimaux.
  return Math.floor((nombres * Math.round(taux * 100)) / (100 * 100 * 365));
}

/** Nombre de journées d'une période (pour l'estimation). */
export function joursEntre(debut: string, fin: string): number {
  return Math.round((Date.parse(`${fin}T00:00:00Z`) - Date.parse(`${debut}T00:00:00Z`)) / 86_400_000);
}

// ---------------------------------------------------------------- Coffres partagés [COF-05]

/** Nombre maximum de participants (en plus du propriétaire). */
export const PARTICIPANTS_MAX = 10;

/** Nombre maximum de coffres partagés qu'une personne peut rejoindre. */
export const COFFRES_REJOINTS_MAX = 10;

/** Nombre maximum de coffres actifs : null = illimité. */
export function limiteCoffres(droits: unknown): number | null {
  const v = (droits as Record<string, unknown> | undefined)?.COFFRES_MAX;
  if (v === null) return null;
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : COFFRES_MAX_PAR_DEFAUT;
}
