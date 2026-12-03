/**
 * Règles proposées par défaut à la création d'une tontine [TON-07] (parametres_plateforme/tontine).
 * Une tontine déjà créée garde ses propres règles, acceptées par ses membres.
 */
export interface ReglesTontine {
  /** Pénalité par cotisation en retard, en % de la cotisation. */
  penalite_retard_pct: number;
  /** Jours après l'échéance avant qu'une cotisation soit en retard. */
  delai_grace_jours: number;
  /** Nombre de retards à partir duquel l'exclusion d'un membre peut être proposée. */
  nb_retards_avant_exclusion: number;
}

/** Valeurs PROVISOIRES, à valider avec l'EMF et les futurs utilisateurs. */
export const REGLES_TONTINE_PAR_DEFAUT: ReglesTontine = { penalite_retard_pct: 5, delai_grace_jours: 2, nb_retards_avant_exclusion: 3 };

/** Mêmes bornes que firestore.rules. Le délai reste inférieur à une semaine, la plus courte fréquence des tours. */
export function erreursReglesTontine(r: ReglesTontine): Partial<Record<keyof ReglesTontine, string>> {
  const e: Partial<Record<keyof ReglesTontine, string>> = {};
  if (!(r.penalite_retard_pct >= 0 && r.penalite_retard_pct <= 20)) e.penalite_retard_pct = 'Entre 0 et 20 %.';
  if (!(Number.isInteger(r.delai_grace_jours) && r.delai_grace_jours >= 0 && r.delai_grace_jours <= 6)) e.delai_grace_jours = 'Entre 0 et 6 jours.';
  if (!(Number.isInteger(r.nb_retards_avant_exclusion) && r.nb_retards_avant_exclusion >= 1 && r.nb_retards_avant_exclusion <= 12)) {
    e.nb_retards_avant_exclusion = 'Entre 1 et 12 retards.';
  }
  return e;
}

/** Pénalité en FCFA pour une cotisation donnée (arrondie au franc). */
export const penaliteRetard = (r: Pick<ReglesTontine, 'penalite_retard_pct'>, cotisation: number) => Math.round((cotisation * r.penalite_retard_pct) / 100);
