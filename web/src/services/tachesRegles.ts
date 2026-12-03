/** Règles d'affichage des traitements planifiés, sans accès à Firebase (testables). */
export type StatutExecution = 'EN_COURS' | 'REUSSIE' | 'PARTIELLE' | 'ECHEC';

/** Traitements connus et délai au-delà duquel l'absence d'exécution est anormale. */
export const TACHES = {
  ANALYSE_LBC_NUIT: { libelle: 'Analyse anti-blanchiment et contrôle des listes', rythme: 'chaque nuit à 2 h', delaiMaxHeures: 26 },
} as const;
export type Tache = keyof typeof TACHES;

/** Au-delà d'une heure sans fin, l'exécution a été interrompue. */
const DUREE_MAX_MS = 3_600_000;

export type EtatTache = 'JAMAIS' | 'EN_RETARD' | 'INTERROMPUE' | StatutExecution;
export const LIBELLES_ETAT_TACHE: Record<EtatTache, string> = {
  REUSSIE: 'Réussi',
  EN_COURS: 'En cours',
  PARTIELLE: 'Incomplet',
  ECHEC: 'Échec',
  INTERROMPUE: 'Interrompu',
  EN_RETARD: 'En retard',
  JAMAIS: 'Jamais exécuté',
};

/** État d'un traitement d'après sa dernière exécution. */
export function etatTache(derniere: { debut: Date; statut: StatutExecution } | null, delaiMaxHeures: number, maintenant: Date): EtatTache {
  if (!derniere) return 'JAMAIS';
  const age = maintenant.getTime() - derniere.debut.getTime();
  if (age > delaiMaxHeures * 3_600_000) return 'EN_RETARD';
  if (derniere.statut === 'EN_COURS' && age > DUREE_MAX_MS) return 'INTERROMPUE';
  return derniere.statut;
}

export interface SuiviTache {
  tache: Tache;
  etat: EtatTache;
  /** Demande l'attention de l'administration NTÊMO. */
  anormal: boolean;
}

/** État de chaque traitement connu. `executions` : de la plus récente à la plus ancienne. */
export function suiviTaches(executions: readonly { tache: string; debut: { toDate(): Date }; statut: StatutExecution }[], maintenant: Date): SuiviTache[] {
  return (Object.keys(TACHES) as Tache[]).map((tache) => {
    const e = executions.find((x) => x.tache === tache);
    const derniere = e ? { debut: e.debut.toDate(), statut: e.statut } : null;
    const etat = etatTache(derniere, TACHES[tache].delaiMaxHeures, maintenant);
    return { tache, etat, anormal: etat !== 'REUSSIE' && etat !== 'EN_COURS' };
  });
}
