import type { Pool } from 'pg';

/**
 * Suppression du compte par le client, depuis l'application (Profil). Le client perd l'accès :
 * connexion, PIN, appareils et numéro sont effacés, et son numéro peut servir à une nouvelle
 * inscription. Sa fiche, ses dossiers d'identité et son historique restent chez son établissement,
 * marqués « Clôturé » : un EMF doit les conserver (obligations de vigilance).
 *
 * On ne supprime pas un compte qui tient encore de l'argent ou des engagements envers d'autres
 * personnes : chaque obstacle est expliqué au client avec ce qu'il doit faire.
 */

export interface EtatSuppression {
  /** Statut de la fiche client (ACTIF, EN_INSCRIPTION, BLOQUE, SUSPENDU, CLOTURE). */
  statut: string;
  /** Compte d'épargne au registre, s'il est ouvert. */
  compte: { solde: number; statut: string } | null;
  coffresActifs: number;
  operationsEnCours: number;
  retraitsEnValidation: number;
  /** Tontines en recrutement ou en cours dont le client est membre ou demandeur. */
  tontines: string[];
  /** Collectes non soldées dont le client est créateur, trésorier ou validateur. */
  collectes: string[];
}

export function obstaclesSuppression(e: EtatSuppression): string[] {
  const o: string[] = [];
  if (e.statut === 'CLOTURE') return ['Ce compte est déjà supprimé.'];
  if (e.statut === 'BLOQUE' || e.statut === 'SUSPENDU') o.push('Votre compte est bloqué ou suspendu : contactez votre établissement pour le clôturer.');
  if (e.compte?.statut === 'GELE') o.push('Votre compte d’épargne est gelé : contactez votre établissement pour le clôturer.');
  if (e.compte && e.compte.solde > 0) o.push('Votre compte d’épargne contient encore de l’argent : retirez-le d’abord.');
  if (e.coffresActifs > 0) o.push(`Vous avez ${e.coffresActifs === 1 ? 'un coffre ouvert' : `${e.coffresActifs} coffres ouverts`} : videz-${e.coffresActifs === 1 ? 'le' : 'les'} et clôturez-${e.coffresActifs === 1 ? 'le' : 'les'} d’abord.`);
  if (e.operationsEnCours > 0) o.push('Une opération mobile money est en cours : attendez qu’elle se termine.');
  if (e.retraitsEnValidation > 0) o.push('Un retrait attend la validation de votre établissement : attendez sa décision ou annulez-le.');
  for (const nom of e.tontines) o.push(`Vous participez à la tontine « ${nom} » : quittez-la, ou attendez qu’elle soit terminée.`);
  for (const titre of e.collectes) o.push(`Vous êtes responsable de la collecte « ${titre} » : clôturez-la et soldez-la d’abord.`);
  return o;
}

/** Mot à taper pour confirmer, en plus du code PIN. */
export const MOT_CONFIRMATION = 'SUPPRIMER';

export function confirmationValide(mot: unknown): boolean {
  return typeof mot === 'string' && mot.trim().toUpperCase() === MOT_CONFIRMATION;
}

/** Coffres ouverts et opérations mobile money en cours du client, au registre. */
export async function etatRegistre(pool: Pool, emfId: string, uid: string): Promise<{ coffresActifs: number; operationsEnCours: number }> {
  const [k, op] = await Promise.all([
    pool.query<{ n: string }>(`SELECT count(*) AS n FROM coffres WHERE emf_id = $1 AND utilisateur_id = $2 AND statut = 'ACTIF'`, [emfId, uid]),
    pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM operations WHERE emf_id = $1 AND initiateur_type = 'UTILISATEUR' AND initiateur_id = $2
         AND statut IN ('INITIEE', 'EN_ATTENTE_OPERATEUR')`,
      [emfId, uid],
    ),
  ]);
  return { coffresActifs: Number(k.rows[0].n), operationsEnCours: Number(op.rows[0].n) };
}

/** Clôture du compte d'épargne au registre (solde nul exigé par le registre lui-même). */
export async function cloturerCompteEpargne(pool: Pool, compteId: string): Promise<void> {
  await pool.query(`UPDATE comptes SET statut = 'CLOTURE', cloture_le = now() WHERE id = $1 AND statut = 'OUVERT'`, [compteId]);
}
