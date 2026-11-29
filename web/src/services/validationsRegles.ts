/**
 * Validations à deux personnes [EMF-11, SFD-05, RG-07]. Sans dépendance : testé dans validationsRegles.test.ts.
 * Les règles Firestore font foi ; ces fonctions servent à expliquer à l'écran pourquoi on peut, ou non, signer.
 */

export type TypeValidation = 'RETRAIT_SEUIL' | 'RETRAIT_COLLECTE' | 'REAPPRO_MARCHAND';
export type StatutValidation = 'EN_ATTENTE' | 'APPROUVEE' | 'REJETEE' | 'EXECUTEE';

export const DUREE_VALIDITE_HEURES = 48;

export interface DemandeValidation {
  type: TypeValidation;
  statut: StatutValidation;
  demandeur: { type: 'CLIENT' | 'PERSONNEL' | 'SYSTEME'; uid: string; nom: string };
  signatures_requises: number;
  approbateurs: string[];
  expire_le: Date;
}

export type RaisonRefus = 'DEJA_TRAITEE' | 'EXPIREE' | 'PROPRE_DEMANDE' | 'DEJA_SIGNE' | 'ROLE';

export const MESSAGES_REFUS: Record<RaisonRefus, string> = {
  DEJA_TRAITEE: 'Cette demande a déjà été traitée.',
  EXPIREE: 'Cette demande a expiré : elle doit être renouvelée.',
  PROPRE_DEMANDE: 'Vous ne pouvez pas valider votre propre demande : une autre personne doit le faire.',
  DEJA_SIGNE: 'Vous avez déjà signé : une autre personne doit apporter la signature suivante.',
  ROLE: 'Seuls les valideurs et gestionnaires de l’EMF peuvent signer.',
};

/** Statut affiché : une demande en attente dont le délai est passé est « expirée ». */
export function statutAffiche(d: DemandeValidation, maintenant: Date): StatutValidation | 'EXPIREE' {
  return d.statut === 'EN_ATTENTE' && maintenant >= d.expire_le ? 'EXPIREE' : d.statut;
}

/** Peut-on signer (approuver) ? null si oui, sinon la raison. */
export function raisonDeNePasSigner(d: DemandeValidation, uid: string, estValideur: boolean, maintenant: Date): RaisonRefus | null {
  if (d.statut !== 'EN_ATTENTE') return 'DEJA_TRAITEE';
  if (maintenant >= d.expire_le) return 'EXPIREE';
  if (!estValideur) return 'ROLE';
  if (d.demandeur.uid === uid) return 'PROPRE_DEMANDE';
  if (d.approbateurs.includes(uid)) return 'DEJA_SIGNE';
  return null;
}

/** Peut-on refuser ? Le demandeur peut annuler sa propre demande (refus motivé). */
export function peutRefuser(d: DemandeValidation, estValideur: boolean, maintenant: Date): boolean {
  return d.statut === 'EN_ATTENTE' && maintenant < d.expire_le && estValideur;
}

/** Statut après une signature de plus. */
export function statutApresSignature(d: DemandeValidation): StatutValidation {
  return d.approbateurs.length + 1 >= d.signatures_requises ? 'APPROUVEE' : 'EN_ATTENTE';
}

export function signaturesRestantes(d: DemandeValidation): number {
  return Math.max(0, d.signatures_requises - d.approbateurs.length);
}

/** Temps restant avant expiration, en minutes (négatif si expirée). */
export function minutesRestantes(d: DemandeValidation, maintenant: Date): number {
  return Math.floor((d.expire_le.getTime() - maintenant.getTime()) / 60_000);
}
