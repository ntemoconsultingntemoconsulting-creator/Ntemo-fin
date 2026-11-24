/**
 * Contrôles automatiques d'un dossier KYC. Sans dépendance : testé dans kycControles.test.ts.
 * Ils aident le gestionnaire EMF ; la décision reste humaine (KYC-05).
 */

export const MAJORITE = 18;

/** Âge en années révolues à une date donnée (AAAA-MM-JJ). null si la date est invalide. */
export function age(dateNaissance: string | null | undefined, jour: string): number | null {
  if (!dateNaissance || !/^\d{4}-\d{2}-\d{2}$/.test(dateNaissance)) return null;
  const [an, mois, j] = dateNaissance.split('-').map(Number);
  const [anJ, moisJ, jJ] = jour.split('-').map(Number);
  let a = anJ - an;
  if (moisJ < mois || (moisJ === mois && jJ < j)) a--;
  return a;
}

export type EtatPiece = 'VALIDE' | 'EXPIRE_BIENTOT' | 'EXPIREE' | 'INCONNUE';

/** Une pièce expirée ne peut pas être acceptée ; « bientôt » = moins de 30 jours. */
export function etatPiece(dateExpiration: string | null | undefined, jour: string): EtatPiece {
  if (!dateExpiration || !/^\d{4}-\d{2}-\d{2}$/.test(dateExpiration)) return 'INCONNUE';
  if (dateExpiration < jour) return 'EXPIREE';
  const dans30 = new Date(`${jour}T00:00:00Z`);
  dans30.setUTCDate(dans30.getUTCDate() + 30);
  return dateExpiration <= dans30.toISOString().slice(0, 10) ? 'EXPIRE_BIENTOT' : 'VALIDE';
}

/** « 3 h », « 2 j 4 h » : depuis combien de temps un dossier attend. */
export function dureeAttente(depuis: Date, maintenant: Date): string {
  const minutes = Math.max(0, Math.floor((maintenant.getTime() - depuis.getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const heures = Math.floor(minutes / 60);
  if (heures < 24) return `${heures} h`;
  const jours = Math.floor(heures / 24);
  return heures % 24 ? `${jours} j ${heures % 24} h` : `${jours} j`;
}

/** Compare deux noms sans tenir compte des accents, de la casse ni des espaces multiples. */
export function memeNom(a: string | null | undefined, b: string | null | undefined): boolean {
  const n = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]+/g, ' ').trim();
  return !!a && !!b && n(a) === n(b);
}

export interface Blocage {
  code: 'MINEUR' | 'PIECE_EXPIREE' | 'DOCUMENTS_MANQUANTS' | 'NAISSANCE_INCONNUE';
  message: string;
}

/** Ce qui interdit de VALIDER le dossier (le refus ou la demande de complément restent possibles). */
export function blocagesValidation(params: {
  dateNaissance: string | null | undefined;
  dateExpiration: string | null | undefined;
  typesDocuments: readonly string[];
  jour: string;
}): Blocage[] {
  const b: Blocage[] = [];
  const a = age(params.dateNaissance, params.jour);
  if (a === null) b.push({ code: 'NAISSANCE_INCONNUE', message: 'Date de naissance absente ou invalide.' });
  else if (a < MAJORITE) b.push({ code: 'MINEUR', message: `Le client a ${a} ans : il doit être majeur.` });
  if (etatPiece(params.dateExpiration, params.jour) === 'EXPIREE') b.push({ code: 'PIECE_EXPIREE', message: 'La pièce d’identité est expirée.' });
  const manquants = ['PIECE_RECTO', 'SELFIE'].filter((t) => !params.typesDocuments.includes(t));
  if (manquants.length) b.push({ code: 'DOCUMENTS_MANQUANTS', message: 'Il manque le recto de la pièce ou le selfie.' });
  return b;
}
