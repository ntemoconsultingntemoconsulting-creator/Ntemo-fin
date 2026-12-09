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

/** Numéro de pièce comparé sans espaces, tirets ni casse. */
export const memePiece = (a: unknown, b: unknown) =>
  typeof a === 'string' && typeof b === 'string' && a.replace(/[\s-]/g, '').toUpperCase() === b.replace(/[\s-]/g, '').toUpperCase() && a.trim() !== '';
