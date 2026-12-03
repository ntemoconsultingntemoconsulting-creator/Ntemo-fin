/** Vrai si un jour (AAAA-MM-JJ) tombe dans la période, bornes comprises ; une borne vide ne limite pas. */
export const dansPeriode = (jour: string, du: string, au: string) => (!du || jour >= du) && (!au || jour <= au);
/** Jour (AAAA-MM-JJ) d'un instant, à l'heure de Brazzaville. */
export const jourLocal = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Brazzaville' }).format(d);
/** Transforme une table de libellés en options de filtre. */
export const enOptions = (libelles: Record<string, string>) => Object.entries(libelles).map(([valeur, libelle]) => ({ valeur, libelle }));
