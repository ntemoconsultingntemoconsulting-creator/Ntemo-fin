import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase/config';

/**
 * Facturation des EMF [FAC-03..06, EMF-13], par les Cloud Functions (registre PostgreSQL).
 * NTÊMO établit et envoie le relevé mensuel ; l'EMF le valide (la facture est alors émise) ou le conteste.
 */

export type StatutReleve = 'BROUILLON' | 'ENVOYE' | 'VALIDE' | 'CONTESTE' | 'ANNULE';
export type StatutFacture = 'EMISE' | 'PAYEE' | 'ANNULEE';

export const LIBELLES_STATUT_RELEVE: Record<StatutReleve, string> = {
  BROUILLON: 'Brouillon',
  ENVOYE: 'Envoyé, en attente de l’EMF',
  VALIDE: 'Validé, facturé',
  CONTESTE: 'Contesté',
  ANNULE: 'Annulé',
};
export const CLASSES_STATUT_RELEVE: Record<StatutReleve, string> = {
  BROUILLON: 'pastille-neutre',
  ENVOYE: 'pastille-avert',
  VALIDE: 'pastille-ok',
  CONTESTE: 'pastille-erreur',
  ANNULE: 'pastille-neutre',
};
export const LIBELLES_STATUT_FACTURE: Record<StatutFacture, string> = { EMISE: 'À payer', PAYEE: 'Payée', ANNULEE: 'Annulée' };
export const CLASSES_STATUT_FACTURE: Record<StatutFacture, string> = { EMISE: 'pastille-avert', PAYEE: 'pastille-ok', ANNULEE: 'pastille-neutre' };
export const LIBELLES_TYPE_COMMISSION = { TOUR_TONTINE: 'Tour de tontine', RETRAIT_COLLECTE: 'Retrait de collecte' } as const;

export interface LigneReleve {
  rang: number;
  libelle: string;
  quantite: number;
  prix_unitaire_ht: number;
  montant_ht: number;
  detail: string | null;
}

export interface Releve {
  id: string;
  emf_id: string;
  periode: string;
  statut: StatutReleve;
  convention_reference: string;
  part_ntemo_pct: number;
  total_commissions: number;
  part_ntemo: number;
  montant_ht: number;
  etabli_par_nom: string;
  etabli_le: string;
  envoye_le: string | null;
  decide_par_nom: string | null;
  decide_le: string | null;
  motif_contestation: string | null;
  motif_annulation: string | null;
  facture_id: string | null;
  facture_numero: string | null;
}

export interface DetailReleve {
  releve: Releve;
  lignes: LigneReleve[];
  commissions: { operation_id: string; type: keyof typeof LIBELLES_TYPE_COMMISSION; montant_base: number; commission: number; part_ntemo: number; terminee_le: string; contexte_id: string | null }[];
}

export interface Convention {
  reference: string;
  part_ntemo_pct: number;
  licence_mode: 'AUCUNE' | 'FORFAIT' | 'VOLUME' | 'MIXTE';
  licence_forfait_mensuel: number;
  licence_prix_par_client: number;
}

export interface ApercuEmf {
  emf: { code: string; sigle: string; raison_sociale: string };
  convention: Convention | null;
  apercu: { lignes: Omit<LigneReleve, 'rang'>[]; total_commissions: number; part_ntemo: number; montant_ht: number; clients_actifs: number; commissions: unknown[] } | null;
  releves: Releve[];
}

export interface Facture {
  id: string;
  numero: string;
  emf_id: string;
  releve_id: string;
  periode: string;
  date_emission: string;
  date_echeance: string;
  montant_ht: number;
  taux_tva: number;
  montant_tva: number;
  montant_ttc: number;
  emetteur: Record<string, string | number | null>;
  destinataire: Record<string, string | null>;
  statut: StatutFacture;
  payee_le: string | null;
  reference_paiement: string | null;
  motif_annulation: string | null;
  modifie_par_nom: string | null;
  /** Total des avoirs émis sur la facture. */
  avoirs_ht: number;
  avoirs_ttc: number;
  /** Part des avoirs émise avant le paiement (le reste est à rembourser). */
  avoirs_avant_paiement_ttc: number;
  /** Avoirs d'autres factures, déduits de celle-ci. */
  deductions_ttc: number;
}

export interface Deduction {
  avoir_id: string;
  numero: string;
  montant_ttc: number;
}

export interface DetailFacture {
  facture: Facture;
  lignes: Omit<LigneReleve, 'detail'>[];
  avoirs: Avoir[];
  deductions: Deduction[];
}

/** Avoir [FAC-05] : pièce numérotée qui corrige tout ou partie d'une facture émise. */
export interface Avoir {
  id: string;
  numero: string;
  facture_id: string;
  facture_numero: string;
  emf_id: string;
  date_emission: string;
  /** Avoir total : annule toute la facture. */
  total: boolean;
  motif: string;
  montant_ht: number;
  taux_tva: number;
  montant_tva: number;
  montant_ttc: number;
  /** La facture était déjà payée : NTÊMO doit cette somme à l'EMF. */
  a_rembourser: boolean;
  emetteur: Record<string, string | number | null>;
  destinataire: Record<string, string | null>;
  emis_par_nom: string;
  /** Règlement d'un avoir à rembourser ; null tant qu'il n'est pas enregistré. */
  reglement_mode: 'REMBOURSEMENT' | 'DEDUCTION' | null;
  regle_le: string | null;
  reglement_reference: string | null;
  deduit_facture_id: string | null;
  deduit_facture_numero: string | null;
}

export interface ResultatAvoir {
  id: string;
  numero: string;
  montant_ttc: number;
  facture_statut: StatutFacture;
  a_rembourser: boolean;
}

/** TVA indicative d'un avoir (le serveur la recalcule ; l'avoir qui solde la facture reprend le reste exact). */
export function montantTvaAvoir(f: Pick<Facture, 'montant_ht' | 'montant_tva' | 'taux_tva' | 'avoirs_ht' | 'avoirs_ttc'>, ht: number): number {
  const dejaTva = f.avoirs_ttc - f.avoirs_ht;
  return ht === f.montant_ht - f.avoirs_ht ? f.montant_tva - dejaTva : Math.min(Math.round(ht * f.taux_tva), f.montant_tva - dejaTva);
}

/** Ce que l'EMF doit encore sur une facture émise, avoirs et déductions retirés. */
export const resteAPayer = (f: Pick<Facture, 'statut' | 'montant_ttc' | 'avoirs_ttc' | 'deductions_ttc'>) =>
  f.statut === 'EMISE' ? f.montant_ttc - f.avoirs_ttc - f.deductions_ttc : 0;

/** Ce que l'EMF a réellement versé pour une facture payée. */
export const montantEncaisse = (f: Pick<Facture, 'statut' | 'montant_ttc' | 'avoirs_avant_paiement_ttc' | 'deductions_ttc'>) =>
  f.statut === 'PAYEE' ? f.montant_ttc - f.avoirs_avant_paiement_ttc - f.deductions_ttc : 0;

/** Avoir dont la somme reste due à l'EMF. */
export const resteARembourser = (a: Pick<Avoir, 'a_rembourser' | 'reglement_mode'>) => a.a_rembourser && !a.reglement_mode;

async function appeler<S>(nom: string, donnees: unknown): Promise<S> {
  if (!functions) throw new Error('Firebase non configuré');
  return (await httpsCallable<unknown, S>(functions, nom)(donnees)).data;
}

export const apercuFacturation = (periode: string) => appeler<ApercuEmf[]>('facturationApercu', { periode });
export const etablirReleve = (emfId: string, periode: string) => appeler<{ id: string; montant_ht: number }>('facturationEtablir', { emfId, periode });
export const envoyerReleve = (releveId: string) => appeler<unknown>('facturationEnvoyer', { releveId });
export const annulerReleve = (releveId: string, motif: string) => appeler<unknown>('facturationAnnulerReleve', { releveId, motif });
export const deciderReleve = (releveId: string, valider: boolean, motif?: string) =>
  appeler<{ statut: StatutReleve; facture: { id: string; numero: string; montant_ttc: number } | null }>('facturationDecider', { releveId, valider, motif });
export const listerReleves = (f: { emfId?: string; periode?: string } = {}) => appeler<Releve[]>('facturationReleves', f);
export const lireReleve = (id: string) => appeler<DetailReleve>('facturationReleve', { id });
export const listerFactures = (emfId?: string) => appeler<Facture[]>('facturationFactures', { emfId });
export const lireFacture = (id: string) => appeler<DetailFacture>('facturationFacture', { id });
export const payerFacture = (id: string, payeeLe: string, reference: string) => appeler<unknown>('facturationPayer', { id, payeeLe, reference });
export const annulerFacture = (id: string, motif: string) => appeler<{ statut: StatutFacture; avoir: ResultatAvoir }>('facturationAnnulerFacture', { id, motif });
/** `montantHt` null : avoir total. */
export const emettreAvoir = (factureId: string, montantHt: number | null, motif: string) => appeler<ResultatAvoir>('facturationAvoir', { factureId, montantHt, motif });
export const listerAvoirs = (emfId?: string) => appeler<Avoir[]>('facturationAvoirs', { emfId });
export const reglerAvoir = (id: string, r: { mode: 'REMBOURSEMENT'; regleLe: string; reference: string } | { mode: 'DEDUCTION'; factureId: string }) =>
  appeler<{ facture_soldee: boolean }>('facturationReglerAvoir', { id, ...r });
export const lireAvoir = (id: string) => appeler<Avoir>('facturationAvoirDetail', { id });

const formatMois = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
/** « 2026-10 » → « octobre 2026 ». */
export const libelleMois = (periode: string) => formatMois.format(new Date(`${periode}-15T12:00:00Z`));
/** « 2026-11-29 » → « 29/11/2026 ». */
export const dateCourte = (j: string | null) => (j ? `${j.slice(8, 10)}/${j.slice(5, 7)}/${j.slice(0, 4)}` : '—');
