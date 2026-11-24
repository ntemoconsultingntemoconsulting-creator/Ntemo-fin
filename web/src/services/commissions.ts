/**
 * Commissions NTÊMO / EMF [RG-05, FAC-03, FAC-04]. Sans dépendance : testé dans commissions.test.ts.
 * - Tontine : prélevée sur chaque tour versé au bénéficiaire.
 * - Collecte : prélevée sur chaque retrait des fonds.
 * Le montant est ensuite partagé entre NTÊMO et l'EMF selon la convention en vigueur.
 */

export const TYPES_COMMISSION = ['TOUR_TONTINE', 'RETRAIT_COLLECTE'] as const;
export type TypeCommission = (typeof TYPES_COMMISSION)[number];

export const LIBELLES_TYPE_COMMISSION: Record<TypeCommission, string> = {
  TOUR_TONTINE: 'Tour de tontine versé',
  RETRAIT_COLLECTE: 'Retrait d’une collecte',
};

export interface RegleCommission {
  /** null = règle générale, valable pour tous les EMF sans règle propre. */
  emf_id: string | null;
  type: TypeCommission;
  /** Pourcentage, de 0 à 100. */
  taux: number;
  minimum: number | null;
  maximum: number | null;
  /** AAAA-MM-JJ, bornes incluses. */
  date_effet: string;
  date_fin: string | null;
  actif: boolean;
}

function enVigueur(r: RegleCommission, jour: string): boolean {
  return r.actif && r.date_effet <= jour && (r.date_fin === null || r.date_fin >= jour);
}

/**
 * Règle applicable à une opération : celle de l'EMF si elle existe, sinon la règle générale.
 * À égalité, la plus récente (date d'effet la plus tardive) l'emporte.
 */
export function regleApplicable<R extends RegleCommission>(
  regles: readonly R[],
  type: TypeCommission,
  emfId: string,
  jour: string,
): R | null {
  const valides = regles.filter((r) => r.type === type && enVigueur(r, jour));
  const plusRecente = (liste: R[]) => [...liste].sort((a, b) => b.date_effet.localeCompare(a.date_effet))[0] ?? null;
  return plusRecente(valides.filter((r) => r.emf_id === emfId)) ?? plusRecente(valides.filter((r) => r.emf_id === null));
}

/** Commission en FCFA entiers, arrondie au franc, bornée par le minimum et le maximum de la règle. */
export function montantCommission(regle: RegleCommission, montant: number): number {
  let c = Math.round((montant * regle.taux) / 100);
  if (regle.minimum !== null) c = Math.max(c, regle.minimum);
  if (regle.maximum !== null) c = Math.min(c, regle.maximum);
  return Math.min(c, montant);
}

/**
 * Partage entre NTÊMO et l'EMF. La part NTÊMO est arrondie à l'entier inférieur :
 * le franc restant éventuel revient à l'EMF, qui détient les fonds. Le total est toujours conservé.
 */
export function partagerCommission(commission: number, partNtemoPct: number): { ntemo: number; emf: number } {
  const ntemo = Math.floor((commission * partNtemoPct) / 100);
  return { ntemo, emf: commission - ntemo };
}

/** Règles qui se chevauchent (même portée, même type, périodes communes) : à corriger. */
export function chevauchements(regles: readonly RegleCommission[]): string[] {
  const actives = regles.filter((r) => r.actif);
  const problemes: string[] = [];
  for (let i = 0; i < actives.length; i++) {
    for (let j = i + 1; j < actives.length; j++) {
      const a = actives[i];
      const b = actives[j];
      if (a.type !== b.type || a.emf_id !== b.emf_id) continue;
      const finA = a.date_fin ?? '9999-12-31';
      const finB = b.date_fin ?? '9999-12-31';
      if (a.date_effet <= finB && b.date_effet <= finA) {
        problemes.push(
          `${LIBELLES_TYPE_COMMISSION[a.type]} (${a.emf_id ?? 'règle générale'}) : deux règles actives se chevauchent ` +
            `à partir du ${(a.date_effet > b.date_effet ? a : b).date_effet}. La plus récente s’applique ; fermez l’ancienne.`,
        );
      }
    }
  }
  return problemes;
}
