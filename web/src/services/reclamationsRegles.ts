/**
 * Règles de traitement des réclamations [SUP-02..05]. Sans dépendance : testé dans reclamationsRegles.test.ts.
 */

export const DELAI_CIBLE_HEURES = 48;

export type StatutReclamation = 'OUVERTE' | 'EN_COURS' | 'ATTENTE_CLIENT' | 'ESCALADEE_EMF' | 'RESOLUE' | 'REJETEE' | 'CLOTUREE';

export const STATUTS_TERMINES: readonly StatutReclamation[] = ['RESOLUE', 'REJETEE', 'CLOTUREE'];

export type Action = 'PRENDRE_EN_CHARGE' | 'ATTENTE_CLIENT' | 'REPRENDRE' | 'ESCALADER' | 'RESOUDRE' | 'REJETER' | 'CLOTURER' | 'ROUVRIR';

/** Actions proposées au support selon l'état (les règles Firestore font foi). */
export function actionsPossibles(statut: StatutReclamation): Action[] {
  switch (statut) {
    case 'OUVERTE':
      return ['PRENDRE_EN_CHARGE', 'ESCALADER', 'RESOUDRE', 'REJETER'];
    case 'EN_COURS':
      return ['ATTENTE_CLIENT', 'ESCALADER', 'RESOUDRE', 'REJETER'];
    case 'ATTENTE_CLIENT':
      return ['REPRENDRE', 'RESOUDRE', 'REJETER'];
    case 'ESCALADEE_EMF':
      return ['REPRENDRE', 'RESOUDRE', 'REJETER'];
    case 'RESOLUE':
    case 'REJETEE':
      return ['CLOTURER', 'ROUVRIR'];
    case 'CLOTUREE':
      return [];
  }
}

/** Statut atteint par une action. */
export const STATUT_APRES: Record<Action, StatutReclamation> = {
  PRENDRE_EN_CHARGE: 'EN_COURS',
  ATTENTE_CLIENT: 'ATTENTE_CLIENT',
  REPRENDRE: 'EN_COURS',
  ESCALADER: 'ESCALADEE_EMF',
  RESOUDRE: 'RESOLUE',
  REJETER: 'REJETEE',
  CLOTURER: 'CLOTUREE',
  ROUVRIR: 'EN_COURS',
};

export interface EtatDelai {
  echeance: Date;
  /** Réclamation terminée dans le délai, ou en cours et encore dans le délai. */
  dansLeDelai: boolean;
  /** Pour une réclamation en cours : temps restant (négatif = retard), en minutes. */
  restantMinutes: number | null;
  /** Pour une réclamation terminée : durée de traitement, en minutes. */
  dureeMinutes: number | null;
}

/** Délai cible de 48 h depuis l'enregistrement (indicateur du cahier des charges, § 1.3). */
export function etatDelai(creeLe: Date, resolueLe: Date | null, maintenant: Date): EtatDelai {
  const echeance = new Date(creeLe.getTime() + DELAI_CIBLE_HEURES * 3_600_000);
  if (resolueLe) {
    return {
      echeance,
      dansLeDelai: resolueLe <= echeance,
      restantMinutes: null,
      dureeMinutes: Math.round((resolueLe.getTime() - creeLe.getTime()) / 60_000),
    };
  }
  const restant = Math.round((echeance.getTime() - maintenant.getTime()) / 60_000);
  return { echeance, dansLeDelai: restant >= 0, restantMinutes: restant, dureeMinutes: null };
}

/** « 3 h 20 », « 2 j 4 h », « 45 min ». */
export function formaterDuree(minutes: number): string {
  const m = Math.abs(minutes);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h} h ${String(m % 60).padStart(2, '0')}` : `${h} h`;
  const j = Math.floor(h / 24);
  return h % 24 ? `${j} j ${h % 24} h` : `${j} j`;
}

/** Numéro lisible, donné au client au téléphone : REC-AAAAMMJJ-XXXX. */
export function numeroReclamation(date: Date, id: string): string {
  const jour = date.toISOString().slice(0, 10).replace(/-/g, '');
  return `REC-${jour}-${id.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase().padEnd(4, '0')}`;
}

export interface Indicateurs {
  ouvertes: number;
  enRetard: number;
  escaladees: number;
  traitees: number;
  /** Part traitée dans le délai de 48 h, en %, sur les réclamations terminées. null si aucune. */
  tauxDansLeDelai: number | null;
  /** Délai moyen de traitement des réclamations terminées, en minutes. */
  delaiMoyenMinutes: number | null;
}

/** Indicateurs du tableau de bord du support (§ 1.3 : délai moyen et part traitée sous 48 h). */
export function indicateurs(
  reclamations: readonly { statut: StatutReclamation; creeLe: Date; resolueLe: Date | null }[],
  maintenant: Date,
): Indicateurs {
  let ouvertes = 0;
  let enRetard = 0;
  let escaladees = 0;
  const durees: number[] = [];
  let dansLeDelai = 0;
  for (const r of reclamations) {
    const termine = STATUTS_TERMINES.includes(r.statut);
    const e = etatDelai(r.creeLe, termine ? r.resolueLe : null, maintenant);
    if (termine) {
      if (e.dureeMinutes !== null) {
        durees.push(e.dureeMinutes);
        if (e.dansLeDelai) dansLeDelai++;
      }
    } else {
      ouvertes++;
      if (!e.dansLeDelai) enRetard++;
      if (r.statut === 'ESCALADEE_EMF') escaladees++;
    }
  }
  return {
    ouvertes,
    enRetard,
    escaladees,
    traitees: durees.length,
    tauxDansLeDelai: durees.length ? Math.round((dansLeDelai / durees.length) * 100) : null,
    delaiMoyenMinutes: durees.length ? Math.round(durees.reduce((s, d) => s + d, 0) / durees.length) : null,
  };
}

// ---------------------------------------------------------------- Pièces jointes [SUP-02]

/** Mêmes limites que storage.rules et firestore.rules : à vérifier avant l'envoi pour un message clair. */
export const PIECES_MAX = 3;
export const TAILLE_PIECE_MAX = 10 * 1024 * 1024;
export const TYPES_PIECE = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'] as const;

export interface FichierAJoindre {
  name: string;
  type: string;
  size: number;
}

/** Problème bloquant pour une sélection de fichiers, ou null si tout peut partir. */
export function controlerPieces(fichiers: readonly FichierAJoindre[]): string | null {
  if (fichiers.length > PIECES_MAX) return `${PIECES_MAX} pièces jointes au plus par message.`;
  for (const f of fichiers) {
    if (!(TYPES_PIECE as readonly string[]).includes(f.type)) return `« ${f.name} » : seules les photos (JPEG, PNG, WebP, HEIC) et les PDF sont acceptés.`;
    if (f.size <= 0) return `« ${f.name} » est vide.`;
    if (f.size >= TAILLE_PIECE_MAX) return `« ${f.name} » dépasse 10 Mo.`;
  }
  return null;
}

/** Nom de fichier sûr pour le stockage : rang, lettres sans accents, chiffres, point, tiret. */
export function nomStockage(nom: string, rang: number): string {
  const propre = nom
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^[._]+/, '')
    .slice(-80);
  return `${rang}-${propre || 'fichier'}`;
}

/** « 1 536 000 » octets → « 1,5 Mo ». */
export function tailleLisible(octets: number): string {
  if (octets < 1024) return `${octets} o`;
  if (octets < 1024 * 1024) return `${Math.round(octets / 1024)} Ko`;
  return `${(octets / (1024 * 1024)).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`;
}
