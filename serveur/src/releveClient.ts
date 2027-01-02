/**
 * Relevé de compte mensuel du client [CPT-08], sans Firebase ni base : périodes proposées, bornes
 * d'un mois à Brazzaville, libellés et totaux. Le relevé part des écritures du registre (la vérité
 * comptable) : chaque ligne est une écriture du compte d'épargne, avec le solde après elle.
 */
import { libelleOperation } from './argentClient.ts';

/** Nombre de mois proposés, du mois en cours vers le passé. */
export const MOIS_PROPOSES = 12;

/** Au-delà, le relevé est refusé (un mois normal en compte quelques dizaines). */
export const LIGNES_MAX = 2000;

const PERIODE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** Droit de l'offre qui ouvre le relevé téléchargeable (réglé dans « Offres et commissions »). */
export function releveInclus(droits: unknown): boolean {
  return (droits as Record<string, unknown> | undefined)?.RELEVES_TELECHARGEABLES === true;
}

/** « 2027-01 » si la période est bien formée, sinon null. */
export function lirePeriode(x: unknown): string | null {
  return typeof x === 'string' && PERIODE.test(x) ? x : null;
}

/** Mois (AAAA-MM) d'un instant, à Brazzaville (UTC+1, sans heure d'été). */
export function moisBrazzaville(instant: Date): string {
  return new Date(instant.getTime() + 3_600_000).toISOString().slice(0, 7);
}

/** Début (inclus) et fin (exclue) d'un mois à Brazzaville, en instants UTC. */
export function bornesMois(periode: string): { debut: Date; fin: Date } {
  const m = PERIODE.exec(periode);
  if (!m) throw new Error(`Période invalide : ${periode}`);
  const annee = Number(m[1]);
  const mois = Number(m[2]);
  const minuit = (a: number, mo: number) => new Date(Date.UTC(a, mo - 1, 1) - 3_600_000);
  return { debut: minuit(annee, mois), fin: mois === 12 ? minuit(annee + 1, 1) : minuit(annee, mois + 1) };
}

/**
 * Mois proposés au client : du mois en cours au mois d'ouverture du compte, au plus
 * [MOIS_PROPOSES], du plus récent au plus ancien.
 */
export function periodesDisponibles(ouvertLe: Date, maintenant: Date, max = MOIS_PROPOSES): string[] {
  const premier = moisBrazzaville(ouvertLe);
  let [a, m] = moisBrazzaville(maintenant).split('-').map(Number);
  const res: string[] = [];
  while (res.length < max) {
    const p = `${a}-${String(m).padStart(2, '0')}`;
    if (p < premier) break;
    res.push(p);
    m -= 1;
    if (m === 0) {
      m = 12;
      a -= 1;
    }
  }
  return res;
}

/** Libellé d'une écriture du compte d'épargne. */
export function libelleEcriture(type: string, sens: 'DEBIT' | 'CREDIT', coffre: string | null): string {
  if (type === 'LIBERATION_RESERVATION') return 'Retrait non abouti : montant restitué';
  if (type === 'MOBILISATION_GARANTIE') return 'Garantie de tontine utilisée';
  if (type === 'TRANSFERT_INTERNE') return sens === 'CREDIT' ? 'Virement reçu' : 'Virement émis';
  return libelleOperation(type, sens === 'CREDIT' ? 1 : -1, coffre);
}

export interface EcritureReleve {
  date: Date;
  type: string;
  /** Sens pour le compte d'épargne (passif) : CREDIT augmente le solde. */
  sens: 'DEBIT' | 'CREDIT';
  montant: number;
  solde_apres: number;
  operation_id: string;
  coffre: string | null;
}

export interface LigneReleveClient {
  date: string;
  libelle: string;
  reference: string;
  debit: number;
  credit: number;
  solde: number;
}

export interface ReleveCalcule {
  solde_ouverture: number;
  solde_cloture: number;
  total_debits: number;
  total_credits: number;
  lignes: LigneReleveClient[];
}

/**
 * Lignes et totaux du relevé. Vérifie que les soldes s'enchaînent : un écart signalerait une
 * écriture manquante, et le relevé serait faux — il est alors refusé plutôt que remis au client.
 */
export function construireReleve(soldeOuverture: number, ecritures: readonly EcritureReleve[]): ReleveCalcule {
  let solde = soldeOuverture;
  let debits = 0;
  let credits = 0;
  const lignes = ecritures.map((e) => {
    const credit = e.sens === 'CREDIT' ? e.montant : 0;
    const debit = e.sens === 'DEBIT' ? e.montant : 0;
    solde += credit - debit;
    if (solde !== e.solde_apres) throw new Error(`Relevé incohérent à l’écriture de l’opération ${e.operation_id}`);
    credits += credit;
    debits += debit;
    return {
      date: e.date.toISOString(),
      libelle: libelleEcriture(e.type, e.sens, e.coffre),
      reference: e.operation_id,
      debit,
      credit,
      solde: e.solde_apres,
    };
  });
  return { solde_ouverture: soldeOuverture, solde_cloture: solde, total_debits: debits, total_credits: credits, lignes };
}

/** Numéro du relevé, imprimé sur le document : RLV-{numéro de compte}-{AAAAMM}. */
export const numeroReleve = (numeroCompte: string, periode: string) => `RLV-${numeroCompte}-${periode.replace('-', '')}`;

// ---------------------------------------------------------------- Coffres du client sur le relevé

export interface MouvementsCoffre {
  nom: string;
  statut: 'ACTIF' | 'CLOTURE';
  cree_le: Date;
  solde_ouverture: number;
  versements: number;
  retraits: number;
  interets: number;
  solde_cloture: number;
}

export interface CoffreReleve {
  nom: string;
  cloture: boolean;
  solde_ouverture: number;
  versements: number;
  retraits: number;
  /** Intérêts versés par l'EMF dans le coffre pendant le mois [COF-06]. */
  interets: number;
  solde_cloture: number;
}

/**
 * Résumé des coffres du client pour le mois : ceux qui avaient de l'argent ou ont bougé, et les
 * coffres ouverts avant la fin du mois. Vérifie que chaque résumé tombe juste (ouverture +
 * versements + intérêts − retraits = clôture) : sinon le relevé est refusé, comme pour l'épargne.
 */
export function coffresDuReleve(coffres: readonly MouvementsCoffre[], arrete: Date): CoffreReleve[] {
  return coffres
    .filter((k) => k.solde_ouverture || k.versements || k.retraits || k.interets || k.solde_cloture || (k.statut === 'ACTIF' && k.cree_le < arrete))
    .map((k) => {
      if (k.solde_ouverture + k.versements + k.interets - k.retraits !== k.solde_cloture) {
        throw new Error(`Relevé incohérent pour le coffre « ${k.nom} »`);
      }
      return {
        nom: k.nom,
        cloture: k.statut === 'CLOTURE',
        solde_ouverture: k.solde_ouverture,
        versements: k.versements,
        retraits: k.retraits,
        interets: k.interets,
        solde_cloture: k.solde_cloture,
      };
    });
}

// ---------------------------------------------------------------- Copie des relevés et envoi mensuel

/**
 * Identifiant de la copie d'un relevé : releves_compte/{compte}_{AAAAMM}, lisible par le serveur
 * seulement. Un mois terminé est établi une fois, puis redonné à l'identique.
 */
export const idCopieReleve = (compteId: string, periode: string) => `${compteId}_${periode.replace('-', '')}`;

/** Mois qui vient de se terminer (AAAA-MM), à Brazzaville. */
export function moisPrecedent(maintenant: Date): string {
  const [a, m] = moisBrazzaville(maintenant).split('-').map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
}

/** Le relevé d'un mois se garde une fois le mois terminé (le mois en cours change encore). */
export const moisTermine = (periode: string, maintenant: Date) => bornesMois(periode).fin <= maintenant;

/** Le compte était-il ouvert avant la fin du mois ? (sinon, pas de relevé à envoyer) */
export const ouvertAvantFin = (ouvertLe: Date, periode: string) => ouvertLe < bornesMois(periode).fin;
