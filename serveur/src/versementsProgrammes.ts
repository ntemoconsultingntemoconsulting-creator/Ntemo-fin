/**
 * Versements programmés vers un coffre [COF-02], sans Firebase ni base : validation, calendrier et
 * suite à donner après un versement. Le client les active avec son code PIN (accord de débit
 * récurrent de son épargne, comme le prélèvement automatique des tontines) et les arrête quand il veut.
 *
 * Le versement part la nuit (signal de 02 h 00) et, en plus, à l'ouverture de l'application par le
 * client. Sa référence est fixée par le coffre et la date : il ne peut jamais partir deux fois.
 */
import { MONTANT_MAX, MONTANT_MIN } from './argentClient.ts';

export const FREQUENCES = ['HEBDOMADAIRE', 'MENSUEL'] as const;
export type Frequence = (typeof FREQUENCES)[number];

/** Après ce nombre d'échecs de suite (solde insuffisant…), la programmation est suspendue. */
export const ECHECS_AVANT_SUSPENSION = 3;

/** Jour du mois : 28 au plus, pour exister chaque mois (février compris). */
export const JOUR_MOIS_MAX = 28;

export interface Programmation {
  montant: number;
  frequence: Frequence;
  /** HEBDOMADAIRE : 1 = lundi … 7 = dimanche. MENSUEL : 1 … 28. */
  jour: number;
}

export interface VersementProgramme extends Programmation {
  emf_id: string;
  uid: string;
  coffre_id: string;
  actif: boolean;
  /** Date (AAAA-MM-JJ, Brazzaville) du prochain versement. */
  prochaine_date: string;
  derniere_date: string | null;
  dernier_resultat: ResultatVersement | null;
  echecs_consecutifs: number;
  suspendu_motif?: string | null;
  /** Versement d'un participant vers le coffre partagé d'un proche [COF-05] (sinon : le propriétaire). */
  participant?: boolean;
}

export type ResultatVersement = 'EFFECTUE' | 'SOLDE_INSUFFISANT' | 'COMPTE_INDISPONIBLE';

export class ProgrammationInvalide extends Error {}

/** Contrôle ce que le client envoie. */
export function validerProgrammation(d: Record<string, unknown>): Programmation {
  const montant = d.montant;
  if (typeof montant !== 'number' || !Number.isSafeInteger(montant) || montant < MONTANT_MIN || montant > MONTANT_MAX) {
    throw new ProgrammationInvalide(`Montant invalide (de ${MONTANT_MIN} à ${MONTANT_MAX} FCFA).`);
  }
  const frequence = d.frequence;
  if (frequence !== 'HEBDOMADAIRE' && frequence !== 'MENSUEL') throw new ProgrammationInvalide('Choisissez chaque semaine ou chaque mois.');
  const jour = d.jour;
  const max = frequence === 'HEBDOMADAIRE' ? 7 : JOUR_MOIS_MAX;
  if (typeof jour !== 'number' || !Number.isInteger(jour) || jour < 1 || jour > max) {
    throw new ProgrammationInvalide(frequence === 'HEBDOMADAIRE' ? 'Choisissez un jour de la semaine.' : `Choisissez un jour du mois, de 1 à ${JOUR_MOIS_MAX}.`);
  }
  return { montant, frequence, jour };
}

const enDate = (jour: string) => new Date(`${jour}T00:00:00Z`);
const enJour = (d: Date) => d.toISOString().slice(0, 10);
const plusJours = (jour: string, n: number) => enJour(new Date(enDate(jour).getTime() + n * 86_400_000));

/** 1 = lundi … 7 = dimanche. */
export const jourSemaine = (jour: string) => ((enDate(jour).getUTCDay() + 6) % 7) + 1;

/** Première date strictement après `apres` qui tombe sur le jour programmé. */
export function prochaineDate(p: Pick<Programmation, 'frequence' | 'jour'>, apres: string): string {
  if (p.frequence === 'HEBDOMADAIRE') {
    const ecart = (p.jour - jourSemaine(apres) + 7) % 7 || 7;
    return plusJours(apres, ecart);
  }
  const d = enDate(apres);
  const ceMois = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), p.jour));
  return enJour(ceMois > d ? ceMois : new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, p.jour)));
}

/** Un versement est dû si sa date est arrivée. Un retard de plusieurs échéances ne fait qu'un versement. */
export const estDu = (v: Pick<VersementProgramme, 'actif' | 'prochaine_date'>, aujourdhui: string) => v.actif && v.prochaine_date <= aujourdhui;

/** Référence du versement d'une date : un versement ne part jamais deux fois. */
export const referenceVersement = (coffreId: string, date: string) => `vprog-${coffreId}-${date}`;

/**
 * Identifiant de la programmation : le coffre pour son propriétaire, le coffre et la personne pour
 * un participant (chacun a la sienne vers un même coffre partagé).
 */
export const idVersement = (coffreId: string, uid: string, participant: boolean) => (participant ? `${coffreId}_${uid}` : coffreId);

/** Référence d'un versement : celle d'un participant inclut la personne (jamais celle du propriétaire). */
export const referenceVersementDe = (v: Pick<VersementProgramme, 'coffre_id' | 'uid' | 'participant'>, date: string) =>
  v.participant ? `vprog-${v.coffre_id}-${v.uid}-${date}` : referenceVersement(v.coffre_id, date);

/** Date du lendemain (AAAA-MM-JJ). */
export const lendemain = (jour: string) => plusJours(jour, 1);

/** La veille d'un versement : prévenir si l'épargne disponible ne le couvre pas. */
export const aPrevenirLaVeille = (v: Pick<VersementProgramme, 'actif' | 'prochaine_date' | 'montant'>, aujourdhui: string, solde: number) =>
  v.actif && v.prochaine_date === lendemain(aujourdhui) && solde < v.montant;

/**
 * État après une tentative du jour : date suivante (toujours après aujourd'hui, même après un retard),
 * compteur d'échecs, suspension après [ECHECS_AVANT_SUSPENSION] échecs de suite.
 */
export function apresTentative(
  v: VersementProgramme,
  resultat: ResultatVersement,
  aujourdhui: string,
): Pick<VersementProgramme, 'prochaine_date' | 'derniere_date' | 'dernier_resultat' | 'echecs_consecutifs' | 'actif' | 'suspendu_motif'> {
  const echecs = resultat === 'EFFECTUE' ? 0 : v.echecs_consecutifs + 1;
  const suspendu = echecs >= ECHECS_AVANT_SUSPENSION;
  return {
    prochaine_date: prochaineDate(v, aujourdhui),
    derniere_date: aujourdhui,
    dernier_resultat: resultat,
    echecs_consecutifs: echecs,
    actif: !suspendu,
    suspendu_motif: suspendu ? resultat : null,
  };
}

/** Ce que l'application affiche. */
export function vueVersement(v: VersementProgramme | null) {
  if (!v) return null;
  return {
    montant: v.montant,
    frequence: v.frequence,
    jour: v.jour,
    actif: v.actif,
    prochaine_date: v.actif ? v.prochaine_date : null,
    derniere_date: v.derniere_date,
    dernier_resultat: v.dernier_resultat,
    echecs_consecutifs: v.echecs_consecutifs,
    suspendu: !v.actif && !!v.suspendu_motif,
  };
}
