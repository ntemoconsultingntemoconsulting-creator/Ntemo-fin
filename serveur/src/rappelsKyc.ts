/**
 * Notifications de la vérification d'identité [KYC-05] : la décision de l'EMF (validée, à
 * compléter, refusée), puis des rappels tant que le client n'a pas envoyé de nouveau dossier.
 * Sans Firebase ni base : testé dans test/rappelsKyc.test.ts.
 *
 * Aucune notification ne contient le numéro de la pièce ni d'autre donnée d'identité : seulement
 * le motif choisi par l'agent (« Pièce illisible ou incomplète », « Merci d'ajouter le verso »…).
 */
import type { Notification } from './notifications.ts';

/** Jours après la décision où le client est relancé (deux rappels au plus). */
export const DELAIS_RAPPEL_KYC = [3, 7] as const;

/** Au-delà, plus de rappel : le client a fait son choix, l'agence peut le contacter. */
export const RAPPELS_KYC_JOURS_MAX = 30;

/**
 * Refus sans invitation à renvoyer un dossier : client mineur, fraude soupçonnée, compte supprimé.
 * Pour ceux-là, ni relance ni « envoyez vos vraies pièces » : l'établissement traite le cas.
 */
export function refusDefinitif(motif: unknown): boolean {
  return typeof motif === 'string' && /mineur|fraude|falsifi|supprim/i.test(motif);
}

export type DecisionKyc = 'VALIDE' | 'REFUSE' | 'A_COMPLETER';

const court = (motif: unknown) => {
  const m = typeof motif === 'string' ? motif.trim().replace(/\s+/g, ' ') : '';
  return m.length > 140 ? `${m.slice(0, 139)}…` : m;
};

/** Notification envoyée au client quand l'agent de l'EMF décide de son dossier. */
export function notificationDecisionKyc(p: { dossierId: string; decision: DecisionKyc; motif: unknown; niveau: number }): Notification {
  const lien = { ecran: 'IDENTITE' as const, id: p.dossierId };
  const motif = court(p.motif);
  switch (p.decision) {
    case 'VALIDE':
      return {
        type: 'KYC_VALIDE',
        titre: 'Identité vérifiée',
        corps: p.niveau >= 3
          ? 'Votre établissement a vérifié votre dossier : vos plafonds sont relevés.'
          : 'Votre établissement a vérifié votre identité : votre compte d’épargne est ouvert.',
        lien,
      };
    case 'A_COMPLETER':
      return {
        type: 'KYC_A_COMPLETER',
        titre: 'Dossier à compléter',
        corps: `${motif ? `Votre établissement demande : ${motif}. ` : ''}Reprenez les photos de vos vraies pièces dans « Vérifier mon identité ».`,
        lien,
      };
    case 'REFUSE':
      return {
        type: 'KYC_REFUSE',
        titre: 'Vérification refusée',
        corps: refusDefinitif(p.motif)
          ? `${motif ? `Motif : ${motif}. ` : ''}Pour toute question, contactez votre établissement.`
          : `${motif ? `Motif : ${motif}. ` : ''}Vous pouvez envoyer un nouveau dossier avec vos propres pièces, lisibles et en cours de validité.`,
        lien,
      };
  }
}

/** Rappel n° [etape] (1 ou 2) d'un dossier à compléter ou refusé. */
export function notificationRappelKyc(p: { dossierId: string; motif: unknown; etape: number }): Notification {
  const motif = court(p.motif);
  return {
    type: 'KYC_RAPPEL',
    titre: p.etape >= DELAIS_RAPPEL_KYC.length ? 'Dernier rappel : votre vérification d’identité' : 'Votre vérification d’identité attend',
    corps: `Votre établissement attend toujours un nouveau dossier${motif ? ` (${motif})` : ''}. `
      + 'Envoyez-le depuis « Vérifier mon identité », avec les photos de vos vraies pièces.',
    lien: { ecran: 'IDENTITE', id: p.dossierId },
  };
}

/**
 * Rappel à envoyer aujourd'hui pour un dossier : 1 ou 2, ou null. On relance seulement un dossier
 * à compléter, ou refusé pour une raison que le client peut corriger, tant qu'il n'a rien renvoyé
 * et que son niveau n'est pas atteint. Si une nuit a été manquée, seul le rappel le plus récent
 * part (chaque rappel a sa clé : il ne part qu'une fois).
 */
export function rappelKycDu(p: {
  statut: unknown;
  motif: unknown;
  /** Jour de la décision (AAAA-MM-JJ, Brazzaville). */
  revuLe: string;
  aujourdhui: string;
  /** Le client a envoyé un dossier après celui-ci. */
  dossierPlusRecent: boolean;
  niveauActuel: number;
  niveauDemande: number;
  statutClient: unknown;
}): number | null {
  if (p.statut !== 'A_COMPLETER' && p.statut !== 'REFUSE') return null;
  if (p.statut === 'REFUSE' && refusDefinitif(p.motif)) return null;
  if (p.dossierPlusRecent || p.niveauActuel >= p.niveauDemande) return null;
  if (['BLOQUE', 'SUSPENDU', 'CLOTURE'].includes(String(p.statutClient))) return null;
  const jours = Math.round((Date.parse(`${p.aujourdhui}T00:00:00Z`) - Date.parse(`${p.revuLe}T00:00:00Z`)) / 86_400_000);
  if (!Number.isFinite(jours) || jours > RAPPELS_KYC_JOURS_MAX) return null;
  let etape: number | null = null;
  DELAIS_RAPPEL_KYC.forEach((d, i) => {
    if (jours >= d) etape = i + 1;
  });
  return etape;
}
