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

/** Répartition des clients par niveau KYC (0 à 3). */
export function parNiveau(niveaux: readonly number[]): { niveau: number; nombre: number }[] {
  return [0, 1, 2, 3].map((niveau) => ({ niveau, nombre: niveaux.filter((n) => n === niveau).length }));
}

/** Part en %, arrondie ; null si le total est nul. */
export function part(n: number, total: number): number | null {
  return total ? Math.round((n / total) * 100) : null;
}
