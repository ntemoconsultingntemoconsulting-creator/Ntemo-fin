/**
 * Connexion des clients de l'application mobile, sans SMS (décision du 09/12/2026, voir
 * docs/decisions/002-connexion-clients.md) : numéro de téléphone + mot de passe, ou compte Google.
 *
 * - Le mot de passe n'est jamais gardé : seule son empreinte scrypt (avec sel) est dans
 *   securite_clients/{uid}, que seul le serveur lit. Le serveur le vérifie et remet un jeton de
 *   connexion Firebase (custom token).
 * - Inscription et connexion par mot de passe exigent la preuve « je ne suis pas un robot »
 *   (Cloudflare Turnstile), vérifiée ici auprès de Cloudflare.
 * - 5 mots de passe erronés : connexion suspendue 15 minutes.
 *
 * Aucune dépendance Firebase : testable isolément.
 */
import { ErreurClient } from './clients.ts';

export const MDP_ECHECS_MAX = 5;
export const MDP_BLOCAGE_MS = 15 * 60_000;

/** Jeton Turnstile refusé d'office dans l'émulateur, pour tester le refus. */
export const JETON_ROBOT_EMULATEUR = 'robot';

const URL_TURNSTILE = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export interface OptionsTurnstile {
  /** Clé secrète du site Turnstile (secret TURNSTILE_SECRET). */
  secret: string | null;
  /** Émulateurs : pas d'appel à Cloudflare, tout jeton non vide est accepté sauf « robot ». */
  emulateur: boolean;
  /** Action attendue (« inscription », « connexion »…), si l'application l'a indiquée au widget. */
  action?: string;
  ip?: string | null;
  fetch?: typeof fetch;
}

/**
 * Vérifie auprès de Cloudflare qu'une personne a résolu le test « je ne suis pas un robot ».
 * Un jeton ne sert qu'une fois et expire après 5 minutes (règle de Cloudflare).
 */
export async function verifierTurnstile(jeton: unknown, o: OptionsTurnstile): Promise<void> {
  if (typeof jeton !== 'string' || !jeton.trim() || jeton.length > 2048) {
    throw new ErreurClient('Confirmez d’abord que vous n’êtes pas un robot.');
  }
  if (o.emulateur) {
    if (jeton === JETON_ROBOT_EMULATEUR) throw new ErreurClient('Vérification « je ne suis pas un robot » échouée. Réessayez.');
    return;
  }
  if (!o.secret) throw new Error('TURNSTILE_SECRET absent : la vérification anti-robot ne peut pas se faire.');
  const corps = new URLSearchParams({ secret: o.secret, response: jeton });
  if (o.ip) corps.set('remoteip', o.ip);
  let r: { success?: boolean; action?: string; 'error-codes'?: string[] };
  try {
    const rep = await (o.fetch ?? fetch)(URL_TURNSTILE, { method: 'POST', body: corps, signal: AbortSignal.timeout(10_000) });
    r = (await rep.json()) as typeof r;
  } catch {
    throw new ErreurClient('Vérification « je ne suis pas un robot » impossible pour le moment. Réessayez.');
  }
  if (!r.success) {
    const expire = r['error-codes']?.some((c) => c === 'timeout-or-duplicate');
    throw new ErreurClient(expire ? 'La vérification a expiré : refaites-la.' : 'Vérification « je ne suis pas un robot » échouée. Réessayez.');
  }
  if (o.action && r.action && r.action !== o.action) throw new ErreurClient('Vérification « je ne suis pas un robot » échouée. Réessayez.');
}

/** État de la connexion par mot de passe, gardé dans securite_clients/{uid}. */
export interface EtatMotDePasse {
  mdp_echecs?: number;
  /** Fin de la suspension, en millisecondes. */
  mdp_bloque_jusqu?: number | null;
}

/** Connexion suspendue ? Renvoie le nombre de minutes restantes, ou 0. */
export function minutesDeBlocage(e: EtatMotDePasse, maintenant: number): number {
  const fin = e.mdp_bloque_jusqu ?? 0;
  return fin > maintenant ? Math.ceil((fin - maintenant) / 60_000) : 0;
}

/** Après un mot de passe erroné : nouvel état et message. */
export function apresEchec(e: EtatMotDePasse, maintenant: number): { etat: Required<EtatMotDePasse>; message: string } {
  // Au blocage, le compteur repart de zéro : après la pause, de nouveau 5 essais.
  const n = (e.mdp_echecs ?? 0) + 1;
  if (n >= MDP_ECHECS_MAX) {
    return {
      etat: { mdp_echecs: 0, mdp_bloque_jusqu: maintenant + MDP_BLOCAGE_MS },
      message: `Trop d’essais. Réessayez dans ${MDP_BLOCAGE_MS / 60_000} minutes, ou utilisez « Mot de passe oublié ».`,
    };
  }
  const reste = MDP_ECHECS_MAX - n;
  return {
    etat: { mdp_echecs: n, mdp_bloque_jusqu: null },
    message: `Numéro ou mot de passe incorrect. Encore ${reste} essai${reste > 1 ? 's' : ''} avant une pause de ${MDP_BLOCAGE_MS / 60_000} minutes.`,
  };
}

export const MESSAGE_IDENTIFIANTS = 'Numéro ou mot de passe incorrect.';
