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
