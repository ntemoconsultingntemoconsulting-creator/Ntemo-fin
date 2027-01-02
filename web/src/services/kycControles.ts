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

// ---------- Lecture automatique des photos (téléphone et Cloud Vision) ----------

/** Lecture d'une face de la pièce par Cloud Vision (indicateurs seulement, pas le texte lu). */
export interface LecturePiece {
  reconnue: boolean;
  numero_lu: boolean;
  nom_lu: boolean;
  prenoms_lus: boolean;
  naissance_lue: boolean;
  delivrance_lue?: boolean | null;
  expiration_lue?: boolean | null;
  mrz: boolean;
  visages: number;
  mots: number;
}

/** Contrôle fait par le téléphone du client au moment de la photo (indicatif). */
export interface ControleAppareil {
  reconnue: boolean;
  essais: number;
  numero_lu?: boolean;
  nom_lu?: boolean;
  mrz?: boolean;
  visage?: boolean;
  visages?: number;
  clignement?: boolean;
}

/** Vérification automatique des photos d'un dossier (verifications_kyc/{dossierId}, lue par l'EMF). */
export interface VerificationKyc {
  statut: 'EN_COURS' | 'FAIT' | 'INDISPONIBLE' | 'ERREUR';
  message?: string;
  recto?: LecturePiece;
  verso?: LecturePiece;
  selfie?: { visages: number; floue: boolean };
  controles_appareil?: Partial<Record<'PIECE_RECTO' | 'PIECE_VERSO' | 'SELFIE', ControleAppareil>>;
  alertes: string[];
}

export type EtatLigne = 'ok' | 'non' | 'sans';

/** Lignes du tableau « Contrôles automatiques » : ce qui a été trouvé sur la pièce. */
export function lignesVerification(v: VerificationKyc): { libelle: string; etat: EtatLigne; detail?: string }[] {
  const faces = [v.recto, v.verso].filter((x): x is LecturePiece => !!x);
  const trouve = (k: keyof Pick<LecturePiece, 'numero_lu' | 'nom_lu' | 'prenoms_lus' | 'naissance_lue'>): EtatLigne =>
    !faces.length ? 'sans' : faces.some((f) => f[k]) ? 'ok' : 'non';
  // Date non saisie (null) ou lecture d'avant cette vérification (absente) : sans objet.
  const date = (k: 'delivrance_lue' | 'expiration_lue'): EtatLigne =>
    !faces.some((f) => typeof f[k] === 'boolean') ? 'sans' : faces.some((f) => f[k] === true) ? 'ok' : 'non';
  const a = v.controles_appareil ?? {};
  const telephone = (t: 'PIECE_RECTO' | 'PIECE_VERSO' | 'SELFIE'): EtatLigne => (a[t] ? (a[t]!.reconnue ? 'ok' : 'non') : 'sans');
  return [
    { libelle: 'Recto reconnu comme une pièce', etat: v.recto ? (v.recto.reconnue ? 'ok' : 'non') : 'sans' },
    { libelle: 'Verso reconnu comme une pièce', etat: v.verso ? (v.verso.reconnue ? 'ok' : 'non') : 'sans' },
    { libelle: 'Photo du titulaire sur le recto', etat: v.recto ? (v.recto.visages > 0 ? 'ok' : 'non') : 'sans' },
    { libelle: 'Numéro saisi retrouvé', etat: trouve('numero_lu') },
    { libelle: 'Nom retrouvé', etat: trouve('nom_lu') },
    { libelle: 'Prénoms retrouvés', etat: trouve('prenoms_lus') },
    { libelle: 'Date de naissance retrouvée', etat: trouve('naissance_lue') },
    { libelle: 'Date d’expiration retrouvée', etat: date('expiration_lue') },
    { libelle: 'Date de délivrance retrouvée', etat: date('delivrance_lue') },
    {
      libelle: 'Un seul visage sur le selfie',
      etat: v.selfie ? (v.selfie.visages === 1 ? 'ok' : 'non') : 'sans',
      detail: v.selfie && v.selfie.visages !== 1 ? `${v.selfie.visages} visage(s)` : undefined,
    },
    { libelle: 'Recto reconnu par le téléphone', etat: telephone('PIECE_RECTO'), detail: a.PIECE_RECTO && !a.PIECE_RECTO.reconnue ? `après ${a.PIECE_RECTO.essais} essais` : undefined },
    { libelle: 'Verso reconnu par le téléphone', etat: telephone('PIECE_VERSO'), detail: a.PIECE_VERSO && !a.PIECE_VERSO.reconnue ? `après ${a.PIECE_VERSO.essais} essais` : undefined },
    { libelle: 'Clignement des yeux au selfie', etat: a.SELFIE?.clignement === undefined ? 'sans' : a.SELFIE.clignement ? 'ok' : 'non' },
  ];
}
