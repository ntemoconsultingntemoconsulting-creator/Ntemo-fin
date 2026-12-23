/**
 * Sécurité du compte client [SEC-01..06, CPT-03, SFD-09] : règles du code PIN, empreinte, blocage.
 *
 * Le PIN n'est jamais conservé : seule son empreinte scrypt (avec un sel propre au client) est gardée,
 * dans une collection Firestore que seul le serveur lit (securite_clients). Le serveur vérifie le PIN
 * à l'ouverture de l'application et pour chaque opération qui fait sortir de l'argent ; après
 * ECHECS_MAX erreurs, le compte est bloqué jusqu'à une réinitialisation (connexion récente et
 * vérification d'identité).
 */
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { ErreurCoffre } from './coffreClient.ts';

const scrypt = promisify(scryptCb) as (pin: string, sel: Buffer, longueur: number, options: object) => Promise<Buffer>;

export class ErreurSecurite extends ErreurCoffre {}

export const ECHECS_MAX = 5;
/** Une réinitialisation du PIN exige une connexion (mot de passe ou Google) de moins de 10 minutes. */
export const FRAICHEUR_CONNEXION_SECONDES = 10 * 60;
const OPTIONS_SCRYPT = { N: 16384, r: 8, p: 1 };

/** PIN de 4 ou 6 chiffres, ni répétitif (1111) ni suite (1234, 654321). */
export function validerPin(v: unknown): string {
  if (typeof v !== 'string' || !/^(\d{4}|\d{6})$/.test(v)) throw new ErreurSecurite('Le code PIN compte 4 ou 6 chiffres.');
  const c = [...v].map(Number);
  const pas = c.slice(1).map((x, i) => x - c[i]);
  if (pas.every((d) => d === 0)) throw new ErreurSecurite('Code trop facile à deviner : évitez les chiffres répétés.');
  if (pas.every((d) => d === 1) || pas.every((d) => d === -1)) throw new ErreurSecurite('Code trop facile à deviner : évitez les suites (1234…).');
  return v;
}

/** PIN saisi pour une opération ou l'ouverture : seulement le format (le reste est vérifié contre l'empreinte). */
export function lirePinSaisi(v: unknown): string {
  if (typeof v !== 'string' || !/^(\d{4}|\d{6})$/.test(v)) throw new ErreurSecurite('Saisissez votre code PIN.');
  return v;
}

export function validerAppareilId(v: unknown): string {
  if (typeof v !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(v)) throw new ErreurSecurite('Appareil non reconnu : relancez l’application.');
  return v;
}

export async function empreintePin(pin: string, sel?: string): Promise<{ sel: string; empreinte: string }> {
  const s = sel ?? randomBytes(16).toString('hex');
  const e = await scrypt(pin, Buffer.from(s, 'hex'), 32, OPTIONS_SCRYPT);
  return { sel: s, empreinte: e.toString('hex') };
}

export async function pinCorrect(pin: string, sel: string, empreinte: string): Promise<boolean> {
  const e = (await empreintePin(pin, sel)).empreinte;
  return timingSafeEqual(Buffer.from(e, 'hex'), Buffer.from(empreinte, 'hex'));
}

/** Clé remise à un appareil quand le client active l'empreinte ou le visage : on n'en garde que le hachage. */
export function nouvelleCleBiometrie(): { cle: string; hachage: string } {
  const cle = randomBytes(32).toString('hex');
  return { cle, hachage: hacherCle(cle) };
}
export const hacherCle = (cle: string) => createHash('sha256').update(cle).digest('hex');
export function cleCorrecte(cle: unknown, hachage: string | null | undefined): boolean {
  if (typeof cle !== 'string' || !/^[0-9a-f]{64}$/.test(cle) || !hachage) return false;
  return timingSafeEqual(Buffer.from(hacherCle(cle), 'hex'), Buffer.from(hachage, 'hex'));
}

/** Message après un PIN faux. */
export function messageEchec(echecs: number): string {
  const reste = ECHECS_MAX - echecs;
  if (reste <= 0) return 'Code PIN incorrect. Votre compte est bloqué : reconnectez-vous pour choisir un nouveau code.';
  return `Code PIN incorrect. Il vous reste ${reste} essai${reste > 1 ? 's' : ''}.`;
}

/** Blocages d'un client vus par l'agence (portail EMF). */
export interface EtatBlocages {
  /** Erreurs de date de naissance ou de pièce (mot de passe ou code PIN oublié). */
  echecs_identite: number;
  /** ECHECS_MAX erreurs : le client ne peut plus rien réinitialiser seul. */
  identite_bloquee: boolean;
  /** Code PIN bloqué : le client le réinitialise lui-même, sauf si son identité est bloquée. */
  pin_bloque: boolean;
  /** Connexion suspendue après des mots de passe erronés (en millisecondes), ou null. */
  mot_de_passe_suspendu_jusqu: number | null;
  maximum: number;
}

export function etatBlocages(
  s: { echecs_identite?: unknown; bloque_le?: unknown; mdp_bloque_jusqu?: unknown } | undefined,
  maintenant: number,
): EtatBlocages {
  const echecs = Math.max(0, Number(s?.echecs_identite ?? 0) || 0);
  const suspendu = typeof s?.mdp_bloque_jusqu === 'number' && s.mdp_bloque_jusqu > maintenant ? s.mdp_bloque_jusqu : null;
  return { echecs_identite: echecs, identite_bloquee: echecs >= ECHECS_MAX, pin_bloque: !!s?.bloque_le, mot_de_passe_suspendu_jusqu: suspendu, maximum: ECHECS_MAX };
}

/** Le client a-t-il quelque chose à débloquer par l'agence ? */
export const aDebloquer = (e: EtatBlocages) => e.echecs_identite > 0 || e.mot_de_passe_suspendu_jusqu !== null;

/**
 * Demande de déblocage saisie à l'agence, pièce d'identité du client en main : numéro et date de
 * naissance lus sur la pièce présentée, et une note facultative.
 */
export function validerDeblocage(d: Record<string, unknown> | undefined): { numero_piece: string; date_naissance: string; note: string | null } {
  const numero = typeof d?.numero_piece === 'string' ? d.numero_piece.trim() : '';
  if (numero.replace(/[\s-]/g, '').length < 4 || numero.length > 40) throw new ErreurSecurite('Saisissez le numéro de la pièce d’identité présentée.');
  const date = typeof d?.date_naissance === 'string' ? d.date_naissance : '';
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date)) throw new ErreurSecurite('Saisissez la date de naissance lue sur la pièce.');
  const note = typeof d?.note === 'string' && d.note.trim() ? d.note.trim().slice(0, 200) : null;
  return { numero_piece: numero, date_naissance: date, note };
}

/** Pour le journal : seulement les 3 derniers caractères de la pièce (minimisation). */
export const pieceMasquee = (numero: string) => `…${numero.replace(/[\s-]/g, '').toUpperCase().slice(-3)}`;

/** Numéro de pièce comparé sans espaces, tirets ni casse. */
export const memePiece = (a: unknown, b: unknown) =>
  typeof a === 'string' && typeof b === 'string' && a.replace(/[\s-]/g, '').toUpperCase() === b.replace(/[\s-]/g, '').toUpperCase() && a.trim() !== '';
