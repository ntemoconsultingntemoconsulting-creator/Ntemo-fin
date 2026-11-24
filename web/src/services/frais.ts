/**
 * Calcul des frais d'une opération à partir de la grille d'un EMF [CPT-04].
 * Fichier sans dépendance (pas de Firebase) : testé seul dans frais.test.ts.
 * Le même calcul sera repris côté serveur pour les vraies opérations.
 */

export const TYPES_OPERATION_FRAIS = ['DEPOT_MM', 'RETRAIT_MM', 'DEPOT_ESPECES', 'TRANSFERT_INTERNE'] as const;
export type TypeOperationFrais = (typeof TYPES_OPERATION_FRAIS)[number];

export const LIBELLES_TYPE_OPERATION: Record<TypeOperationFrais, string> = {
  DEPOT_MM: 'Dépôt mobile money',
  RETRAIT_MM: 'Retrait mobile money',
  DEPOT_ESPECES: 'Dépôt en espèces (agent)',
  TRANSFERT_INTERNE: 'Transfert entre clients',
};

export const OPERATEURS_FRAIS = ['MTN', 'AIRTEL', 'TOUS'] as const;
export type OperateurFrais = (typeof OPERATEURS_FRAIS)[number];

export const PAYEURS = ['CLIENT', 'NTEMO', 'EMF'] as const;
export type Payeur = (typeof PAYEURS)[number];

export const LIBELLES_PAYEUR: Record<Payeur, string> = {
  CLIENT: 'Le client',
  NTEMO: 'NTÊMO',
  EMF: 'L’EMF',
};

export interface LigneFrais {
  type_operation: TypeOperationFrais;
  operateur: OperateurFrais;
  mode: 'FIXE' | 'POURCENTAGE';
  /** FIXE : montant en FCFA (entier). POURCENTAGE : taux de 0 à 100. */
  valeur: number;
  /** Bornes du frais calculé (mode POURCENTAGE surtout). */
  minimum: number | null;
  maximum: number | null;
  /** Tranche de montant d'opération concernée, bornes incluses ; tranche_max null = sans limite. */
  tranche_min: number;
  tranche_max: number | null;
  payeur: Payeur;
  actif: boolean;
}

export interface ResultatFrais {
  frais: number;
  payeur: Payeur;
  ligne: LigneFrais;
}

function dansTranche(l: LigneFrais, montant: number): boolean {
  return montant >= l.tranche_min && (l.tranche_max === null || montant <= l.tranche_max);
}

/**
 * Frais d'une opération, en FCFA entiers (arrondi au franc le plus proche).
 * Une ligne propre à l'opérateur l'emporte sur une ligne « TOUS ».
 * Renvoie null si aucune ligne active ne couvre ce montant : l'opération doit alors être refusée,
 * car on ne peut pas afficher ses frais à l'avance (CPT-04).
 */
export function calculerFrais(
  lignes: readonly LigneFrais[],
  type: TypeOperationFrais,
  operateur: Exclude<OperateurFrais, 'TOUS'>,
  montant: number,
): ResultatFrais | null {
  if (!Number.isInteger(montant) || montant <= 0) return null;
  const candidates = lignes.filter((l) => l.actif && l.type_operation === type && dansTranche(l, montant));
  const ligne = candidates.find((l) => l.operateur === operateur) ?? candidates.find((l) => l.operateur === 'TOUS');
  if (!ligne) return null;

  let frais = ligne.mode === 'FIXE' ? ligne.valeur : Math.round((montant * ligne.valeur) / 100);
  if (ligne.minimum !== null) frais = Math.max(frais, ligne.minimum);
  if (ligne.maximum !== null) frais = Math.min(frais, ligne.maximum);
  return { frais, payeur: ligne.payeur, ligne };
}

/** Problèmes de cohérence d'une grille (non bloquants à la saisie, à corriger avant mise en service). */
export function controlerGrille(lignes: readonly LigneFrais[]): string[] {
  const problemes: string[] = [];
  const actives = lignes.filter((l) => l.actif);
  for (let i = 0; i < actives.length; i++) {
    for (let j = i + 1; j < actives.length; j++) {
      const a = actives[i];
      const b = actives[j];
      if (a.type_operation !== b.type_operation || a.operateur !== b.operateur) continue;
      const finA = a.tranche_max ?? Infinity;
      const finB = b.tranche_max ?? Infinity;
      if (a.tranche_min <= finB && b.tranche_min <= finA) {
        problemes.push(
          `${LIBELLES_TYPE_OPERATION[a.type_operation]} (${a.operateur}) : deux tranches se chevauchent ` +
            `(${a.tranche_min}–${a.tranche_max ?? '∞'} et ${b.tranche_min}–${b.tranche_max ?? '∞'}).`,
        );
      }
    }
  }
  for (const type of ['DEPOT_MM', 'RETRAIT_MM'] as const) {
    for (const op of ['MTN', 'AIRTEL'] as const) {
      if (!actives.some((l) => l.type_operation === type && (l.operateur === op || l.operateur === 'TOUS'))) {
        problemes.push(`${LIBELLES_TYPE_OPERATION[type]} ${op} : aucun frais défini. Ces opérations seront refusées.`);
      }
    }
  }
  return problemes;
}
