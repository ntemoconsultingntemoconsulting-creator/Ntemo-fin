/**
 * Calcul des frais d'une opération à partir de la grille d'un EMF [CPT-04].
 * Même règle que web/src/services/frais.ts (affichage et simulateur) : le serveur refait
 * le calcul lui-même et ne fait jamais confiance au montant de frais envoyé par le navigateur.
 */

export type Payeur = 'CLIENT' | 'NTEMO' | 'EMF';

export interface LigneFrais {
  type_operation: string;
  operateur: 'MTN' | 'AIRTEL' | 'TOUS';
  mode: 'FIXE' | 'POURCENTAGE';
  valeur: number;
  minimum: number | null;
  maximum: number | null;
  tranche_min: number;
  tranche_max: number | null;
  payeur: Payeur;
  actif: boolean;
}

export interface ResultatFrais {
  /** Frais calculés selon la grille. */
  frais: number;
  payeur: Payeur;
  /** Part retenue sur le montant du client (0 si NTÊMO ou l'EMF prennent les frais à leur charge). */
  fraisClient: number;
}

/**
 * Frais d'une opération en FCFA entiers. Une ligne propre à l'opérateur l'emporte sur « TOUS » ;
 * sans opérateur (espèces au guichet), seules les lignes « TOUS » s'appliquent.
 * null : aucune ligne active ne couvre ce montant, l'opération doit être refusée.
 */
export function calculerFrais(
  lignes: readonly LigneFrais[],
  type: string,
  operateur: 'MTN' | 'AIRTEL' | null,
  montant: number,
): ResultatFrais | null {
  if (!Number.isSafeInteger(montant) || montant <= 0) return null;
  const candidates = lignes.filter(
    (l) => l.actif && l.type_operation === type && montant >= l.tranche_min && (l.tranche_max === null || montant <= l.tranche_max),
  );
  const ligne = (operateur && candidates.find((l) => l.operateur === operateur)) || candidates.find((l) => l.operateur === 'TOUS');
  if (!ligne) return null;
  let frais = ligne.mode === 'FIXE' ? ligne.valeur : Math.round((montant * ligne.valeur) / 100);
  if (ligne.minimum !== null) frais = Math.max(frais, ligne.minimum);
  if (ligne.maximum !== null) frais = Math.min(frais, ligne.maximum);
  return { frais, payeur: ligne.payeur, fraisClient: ligne.payeur === 'CLIENT' ? frais : 0 };
}
