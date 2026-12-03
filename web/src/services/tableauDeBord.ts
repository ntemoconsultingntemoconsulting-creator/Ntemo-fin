/**
 * Calculs du tableau de bord [ADM-05, § 1.3]. Sans dépendance : testé dans tableauDeBord.test.ts.
 */

/** Lundi (AAAA-MM-JJ) de la semaine d'une date. */
export function lundi(jour: string): string {
  const d = new Date(`${jour}T00:00:00Z`);
  const decalage = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - decalage);
  return d.toISOString().slice(0, 10);
}

/** Nombre d'inscriptions par semaine, sur les `nb` dernières semaines (la plus ancienne d'abord). */
export function parSemaine(dates: readonly (string | null)[], aujourdhui: string, nb = 12): { semaine: string; nombre: number }[] {
  const fin = lundi(aujourdhui);
  const semaines: string[] = [];
  for (let i = nb - 1; i >= 0; i--) {
    const d = new Date(`${fin}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 7 * i);
    semaines.push(d.toISOString().slice(0, 10));
  }
  const compte = new Map(semaines.map((s) => [s, 0]));
  for (const date of dates) {
    if (!date) continue;
    const s = lundi(date);
    if (compte.has(s)) compte.set(s, (compte.get(s) ?? 0) + 1);
  }
  return semaines.map((semaine) => ({ semaine, nombre: compte.get(semaine) ?? 0 }));
}

/** Total atteint à la fin de chaque semaine. Les éléments sans date connue sont comptés dès le départ. */
export function cumulParSemaine(dates: readonly (string | null)[], aujourdhui: string, nb = 12): { semaine: string; total: number }[] {
  const semaines = parSemaine(dates, aujourdhui, nb);
  let total = dates.filter((d) => !d || lundi(d) < semaines[0].semaine).length;
  return semaines.map(({ semaine, nombre }) => ({ semaine, total: (total += nombre) }));
}

/** Répartition des clients par niveau KYC (0 à 3). */
export function parNiveau(niveaux: readonly number[]): { niveau: number; nombre: number }[] {
  return [0, 1, 2, 3].map((niveau) => ({ niveau, nombre: niveaux.filter((n) => n === niveau).length }));
}

/** Part en %, arrondie ; null si le total est nul. */
export function part(n: number, total: number): number | null {
  return total ? Math.round((n / total) * 100) : null;
}

/** Décale une date (AAAA-MM-JJ) de `n` jours. */
export function decalerJour(jour: string, n: number): string {
  const d = new Date(`${jour}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Série journalière complète entre `du` et `au` (inclus) : les jours sans valeur valent 0,
 * pour qu'un graphique ne fasse pas disparaître les jours creux.
 */
export function serieJournaliere<T extends { jour: string }>(du: string, au: string, valeurs: readonly T[], zero: Omit<T, 'jour'>): T[] {
  const parJour = new Map(valeurs.map((v) => [v.jour, v]));
  const serie: T[] = [];
  for (let j = du; j <= au; j = decalerJour(j, 1)) serie.push(parJour.get(j) ?? ({ ...zero, jour: j } as T));
  return serie;
}

/**
 * Haut de l'axe : un nombre rond dont la moitié est aussi un nombre rond.
 * Petites valeurs : entier pair (pas de « 1, 1, 0 ») ; au-delà de 10 : 1, 2 ou 5 × 10^k (20, 50, 2 000 000…).
 */
export function echelleRonde(max: number): number {
  if (max <= 10) return max > 1 && max % 2 ? max + 1 : Math.max(1, max);
  const puissance = 10 ** Math.floor(Math.log10(max));
  for (const m of [1, 2, 5, 10]) if (m * puissance >= max) return m * puissance;
  return 10 * puissance;
}

const simplifier = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Recherche sans accents ni majuscules ; un numéro (4 chiffres ou plus) est trouvé quels que soient ses espaces. */
export function contient(q: string, ...champs: (string | null | undefined)[]): boolean {
  const cherche = simplifier(q.trim());
  const chiffres = /^[\d\s+.-]+$/.test(cherche) ? cherche.replace(/\D/g, '') : '';
  return champs.some((c) => !!c && (simplifier(c).includes(cherche) || (chiffres.length >= 4 && c.replace(/\D/g, '').includes(chiffres))));
}

export interface Periode {
  du: string;
  au: string;
  /** Vrai si la période a été choisie au jour près (calendrier, 7 ou 30 jours) ; sinon, des mois civils jusqu'à aujourd'hui. */
  datee: boolean;
  /** Mois civils touchés (1 à 12). */
  nbMois: number;
  /** Semaines (du lundi) touchées. */
  nbSemaines: number;
  /** Vrai si la période demandée dépassait 12 mois et a été raccourcie. */
  raccourcie: boolean;
}

/** Raccourcis de période du tableau de bord ; 6 mois par défaut. */
export const RACCOURCIS = { '7j': '7 jours', '30j': '30 jours', '3m': '3 mois', '6m': '6 mois', '12m': '12 mois' } as const;
export type Raccourci = keyof typeof RACCOURCIS;

/** Premier jour du mois situé `n` mois avant celui d'un jour. */
function debutMois(jour: string, n: number): string {
  return new Date(Date.UTC(Number(jour.slice(0, 4)), Number(jour.slice(5, 7)) - 1 - n, 1)).toISOString().slice(0, 10);
}

const dateValide = (d: string | null | undefined) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) ? d : null);

/** Période du tableau de bord : les dates du calendrier priment sur le raccourci. Jamais dans le futur, 12 mois au plus. */
export function resoudrePeriode(choix: { du?: string | null; au?: string | null; raccourci?: string | null }, jour: string): Periode {
  let du = dateValide(choix.du);
  let au = dateValide(choix.au);
  const raccourci: Raccourci = choix.raccourci && choix.raccourci in RACCOURCIS ? (choix.raccourci as Raccourci) : '6m';
  const nombre = Number.parseInt(raccourci, 10);
  if (!du && !au && raccourci.endsWith('m'))
    return { du: debutMois(jour, nombre - 1), au: jour, datee: false, nbMois: nombre, nbSemaines: Math.round((nombre * 52) / 12), raccourcie: false };
  if (!du && !au) du = decalerJour(jour, 1 - nombre);
  if (!au || au > jour) au = jour;
  if (!du) du = debutMois(au, 5);
  if (du > au) [du, au] = [au, du > jour ? jour : du];
  const limite = debutMois(au, 11);
  const raccourcie = du < limite;
  if (raccourcie) du = limite;
  const nbMois = (Number(au.slice(0, 4)) - Number(du.slice(0, 4))) * 12 + Number(au.slice(5, 7)) - Number(du.slice(5, 7)) + 1;
  const nbSemaines = (Date.parse(lundi(au)) - Date.parse(lundi(du))) / (7 * 86_400_000) + 1;
  return { du, au, datee: true, nbMois, nbSemaines, raccourcie };
}
