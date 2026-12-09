/**
 * Règles métier des clients de l'application mobile : inscription et dépôt du dossier KYC
 * [KYC-01..05, KYC-08]. Aucune dépendance Firebase : testable isolément, partagé avec les Cloud Functions.
 *
 * Les clients n'écrivent rien directement dans Firestore (règles : create interdit) : tout passe par
 * le serveur, qui vérifie et journalise. Un client n'a AUCUN claim (ni rôle, ni emf_id) : son EMF est
 * dans sa fiche utilisateurs/{uid}, jamais dans son jeton, pour qu'il ne soit jamais pris pour du
 * personnel de l'EMF par les règles de sécurité.
 */

export class ErreurClient extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ErreurClient';
  }
}

export const MAJORITE = 18;
export const TYPES_PIECE = ['CNI', 'PASSEPORT', 'CARTE_CONSULAIRE', 'PERMIS', 'CARTE_REFUGIE'] as const;
export const TYPES_DOCUMENT_KYC = ['PIECE_RECTO', 'PIECE_VERSO', 'SELFIE', 'JUSTIF_DOMICILE'] as const;
export const LANGUES = ['fr', 'ln', 'kg'] as const;
/** Documents légaux à accepter à l'inscription. */
export const DOCUMENTS_INSCRIPTION = ['CGU', 'CONFIDENTIALITE'] as const;

export type TypePiece = (typeof TYPES_PIECE)[number];
export type TypeDocumentKyc = (typeof TYPES_DOCUMENT_KYC)[number];

const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const ID_DOSSIER = /^[A-Za-z0-9_-]{8,64}$/;

function texte(valeur: unknown, libelle: string, max: number, min = 1): string {
  if (typeof valeur !== 'string' || valeur.trim().length < min) throw new ErreurClient(`${libelle} obligatoire.`);
  const t = valeur.trim().replace(/\s+/g, ' ');
  if (t.length > max) throw new ErreurClient(`${libelle} trop long (${max} caractères maximum).`);
  return t;
}
function texteOptionnel(valeur: unknown, libelle: string, max: number): string | null {
  if (valeur === undefined || valeur === null || (typeof valeur === 'string' && !valeur.trim())) return null;
  return texte(valeur, libelle, max);
}
function jourValide(v: unknown): v is string {
  if (typeof v !== 'string' || !JOUR.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Âge en années révolues à une date donnée (AAAA-MM-JJ). */
export function age(dateNaissance: string, jour: string): number {
  const [an, mois, j] = dateNaissance.split('-').map(Number);
  const [anJ, moisJ, jJ] = jour.split('-').map(Number);
  let a = anJ - an;
  if (moisJ < mois || (moisJ === mois && jJ < j)) a--;
  return a;
}

/** Numéro de téléphone au format E.164 (fourni par Firebase Auth) → « +242 06 123 45 67 » pour le Congo. */
export function telephoneLisible(e164: string): string {
  const m = /^\+242(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(e164);
  return m ? `+242 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : e164;
}

/** « +242 06 123 45 67 » (forme gardée dans la fiche) → « +242061234567 ». */
export const telephoneE164 = (lisible: string) => lisible.replace(/\s/g, '');

/**
 * Numéro saisi par le client (« 06 123 45 67 », « +242 06… », « 00242… ») → E.164. Seuls les
 * numéros mobiles congolais (04, 05, 06 : Airtel et MTN) sont acceptés : ils servent au mobile money.
 */
export function validerTelephone(v: unknown): string {
  if (typeof v !== 'string') throw new ErreurClient('Numéro de téléphone obligatoire.');
  let n = v.replace(/[\s.()-]/g, '');
  if (n.startsWith('00')) n = `+${n.slice(2)}`;
  if (/^242\d{9}$/.test(n)) n = `+${n}`;
  if (/^0\d{8}$/.test(n)) n = `+242${n}`;
  if (!/^\+2420[456]\d{7}$/.test(n)) throw new ErreurClient('Numéro invalide : un numéro MTN ou Airtel à 9 chiffres (06…, 05…, 04…).');
  return n;
}

export const MOT_DE_PASSE_MIN = 8;
const MOTS_DE_PASSE_COURANTS = ['password', 'motdepasse', 'azerty', 'qwerty', 'abcdef', 'ntemo', 'bonjour', 'congo', 'brazzaville'];

/** Mot de passe choisi par le client : 8 à 64 caractères, au moins une lettre et un chiffre. */
export function validerMotDePasse(v: unknown): string {
  if (typeof v !== 'string' || v.length < MOT_DE_PASSE_MIN) throw new ErreurClient(`Le mot de passe compte au moins ${MOT_DE_PASSE_MIN} caractères.`);
  if (v.length > 64) throw new ErreurClient('Mot de passe trop long (64 caractères maximum).');
  if (!/\p{L}/u.test(v) || !/\d/.test(v)) throw new ErreurClient('Le mot de passe doit contenir au moins une lettre et un chiffre.');
  const simple = v.toLowerCase().replace(/[^a-z0-9]/g, '');
  const repete = /^(.)\1+$/u.test(v.replace(/\d/g, '')) && /^(\d)\1+$/.test(v.replace(/\D/g, ''));
  if (repete || MOTS_DE_PASSE_COURANTS.some((m) => simple.startsWith(m))) throw new ErreurClient('Mot de passe trop facile à deviner.');
  return v;
}

/** Nom en majuscules, prénoms avec une majuscule à chaque mot, comme sur les pièces congolaises. */
const majusculeInitiale = (t: string) => t.toLocaleLowerCase('fr').replace(/(^|[\s'’-])(\p{L})/gu, (_, sep: string, l: string) => sep + l.toLocaleUpperCase('fr'));

/** Identité complète et établissement : demandés avec le dossier de vérification d'identité. */
export interface IdentiteValidee {
  emf_id: string;
  nom: string;
  prenoms: string;
  date_naissance: string;
  sexe: 'M' | 'F' | null;
  ville: string;
  quartier: string | null;
  profession: string | null;
}

/** Date de naissance AAAA-MM-JJ d'une personne majeure. */
function validerNaissance(v: unknown, jour: string): string {
  if (!jourValide(v)) throw new ErreurClient('Date de naissance invalide (AAAA-MM-JJ).');
  if (v > jour) throw new ErreurClient('Date de naissance dans le futur.');
  if (age(v, jour) < MAJORITE) throw new ErreurClient(`Il faut avoir au moins ${MAJORITE} ans pour ouvrir un compte.`);
  if (age(v, jour) > 120) throw new ErreurClient('Date de naissance invalide.');
  return v;
}

/** Valide l'identité envoyée avec le dossier KYC (ou, pour l'ancien formulaire, à l'inscription). */
export function validerIdentite(d: Record<string, unknown>, jour: string): IdentiteValidee {
  const emf_id = texte(d.emf_id, 'Établissement', 31, 2);
  const nom = texte(d.nom, 'Nom', 80).toLocaleUpperCase('fr');
  const prenoms = majusculeInitiale(texte(d.prenoms, 'Prénoms', 120));
  const date_naissance = validerNaissance(d.date_naissance, jour);
  if (d.sexe != null && d.sexe !== '' && d.sexe !== 'M' && d.sexe !== 'F') throw new ErreurClient('Sexe invalide.');
  const sexe = d.sexe === 'M' || d.sexe === 'F' ? d.sexe : null;
  const ville = texte(d.ville, 'Ville', 80);
  const quartier = texteOptionnel(d.quartier, 'Quartier', 80);
  const profession = texteOptionnel(d.profession, 'Profession', 80);
  return { emf_id, nom, prenoms, date_naissance, sexe, ville, quartier, profession };
}

export interface InscriptionValidee {
  prenoms: string;
  date_naissance: string;
  langue: (typeof LANGUES)[number];
  code_parrainage: string | null;
  /** Identifiants des versions publiées acceptées, par type. */
  acceptations: Record<(typeof DOCUMENTS_INSCRIPTION)[number], string>;
  /**
   * Identité complète et établissement, si l'application les envoie dès l'inscription (ancien
   * formulaire). Sinon (depuis le 09/12/2026), ils arrivent avec le dossier d'identité.
   */
  identite: IdentiteValidee | null;
}

/**
 * Valide l'inscription envoyée par l'application : prénom, date de naissance (majorité, et preuve
 * pour « mot de passe oublié »), parrainage et conditions acceptées. `jour` : date du jour (AAAA-MM-JJ).
 */
export function validerInscription(d: Record<string, unknown>, jour: string): InscriptionValidee {
  const identite = d.emf_id != null && d.emf_id !== '' ? validerIdentite(d, jour) : null;
  const prenoms = identite?.prenoms ?? majusculeInitiale(texte(d.prenoms, 'Prénom', 120));
  const date_naissance = identite?.date_naissance ?? validerNaissance(d.date_naissance, jour);
  const langue = (LANGUES as readonly unknown[]).includes(d.langue) ? (d.langue as InscriptionValidee['langue']) : 'fr';
  const code = texteOptionnel(d.code_parrainage, 'Code de parrainage', 20);
  if (code && !/^[A-Za-z0-9]{3,20}$/.test(code)) throw new ErreurClient('Code de parrainage invalide.');

  const brut = d.acceptations;
  if (!brut || typeof brut !== 'object') throw new ErreurClient('Vous devez accepter les conditions générales et la politique de confidentialité.');
  const acceptations = {} as InscriptionValidee['acceptations'];
  for (const type of DOCUMENTS_INSCRIPTION) {
    const id = (brut as Record<string, unknown>)[type];
    if (typeof id !== 'string' || !id) throw new ErreurClient('Vous devez accepter les conditions générales et la politique de confidentialité.');
    acceptations[type] = id;
  }
  return { prenoms, date_naissance, langue, code_parrainage: code ? code.toUpperCase() : null, acceptations, identite };
}

export interface DossierKycValide {
  dossier_id: string;
  niveau_demande: 2 | 3;
  type_piece: TypePiece;
  numero_piece: string;
  date_delivrance: string | null;
  date_expiration: string;
  documents: { type: TypeDocumentKyc; chemin: string }[];
}

/**
 * Valide un dossier KYC déposé par le client. Les photos doivent avoir été déposées au préalable
 * dans Storage, sous kyc/{emfId}/{uid}/{dossierId}/ (les règles Storage n'y autorisent que le client).
 */
export function validerDossierKyc(
  d: Record<string, unknown>,
  ctx: { uid: string; emfId: string; niveauActuel: number; jour: string },
): DossierKycValide {
  if (typeof d.dossier_id !== 'string' || !ID_DOSSIER.test(d.dossier_id)) throw new ErreurClient('Identifiant de dossier invalide.');
  const niveau_demande = d.niveau_demande === 2 || d.niveau_demande === 3 ? d.niveau_demande : null;
  if (!niveau_demande) throw new ErreurClient('Niveau demandé invalide (2 ou 3).');
  if (niveau_demande <= ctx.niveauActuel) throw new ErreurClient('Votre identité est déjà vérifiée à ce niveau.');
  if (!(TYPES_PIECE as readonly unknown[]).includes(d.type_piece)) throw new ErreurClient('Type de pièce invalide.');
  const numero_piece = texte(d.numero_piece, 'Numéro de la pièce', 40, 3);
  if (!jourValide(d.date_expiration)) throw new ErreurClient('Date d’expiration de la pièce obligatoire (AAAA-MM-JJ).');
  if (d.date_expiration < ctx.jour) throw new ErreurClient('Cette pièce est expirée : elle ne peut pas être acceptée.');
  let date_delivrance: string | null = null;
  if (d.date_delivrance != null && d.date_delivrance !== '') {
    if (!jourValide(d.date_delivrance)) throw new ErreurClient('Date de délivrance invalide (AAAA-MM-JJ).');
    if (d.date_delivrance > ctx.jour) throw new ErreurClient('Date de délivrance dans le futur.');
    if (d.date_delivrance >= d.date_expiration) throw new ErreurClient('La date de délivrance doit précéder la date d’expiration.');
    date_delivrance = d.date_delivrance;
  }

  if (!Array.isArray(d.documents)) throw new ErreurClient('Photos du dossier manquantes.');
  const prefixe = `kyc/${ctx.emfId}/${ctx.uid}/${d.dossier_id}/`;
  const documents: DossierKycValide['documents'] = [];
  const vus = new Set<string>();
  for (const x of d.documents as unknown[]) {
    const o = (x ?? {}) as Record<string, unknown>;
    if (!(TYPES_DOCUMENT_KYC as readonly unknown[]).includes(o.type)) throw new ErreurClient('Type de photo invalide.');
    if (typeof o.chemin !== 'string' || !o.chemin.startsWith(prefixe) || o.chemin.includes('..') || o.chemin.length > 300) {
      throw new ErreurClient('Emplacement de photo invalide.');
    }
    if (vus.has(o.type as string)) throw new ErreurClient('Une même photo est envoyée deux fois.');
    vus.add(o.type as string);
    documents.push({ type: o.type as TypeDocumentKyc, chemin: o.chemin });
  }
  const requis: TypeDocumentKyc[] = d.type_piece === 'PASSEPORT' ? ['PIECE_RECTO', 'SELFIE'] : ['PIECE_RECTO', 'PIECE_VERSO', 'SELFIE'];
  if (niveau_demande === 3) requis.push('JUSTIF_DOMICILE');
  const manquants = requis.filter((t) => !vus.has(t));
  if (manquants.length) throw new ErreurClient(`Photos manquantes : ${manquants.map((t) => LIBELLES_DOCUMENT[t]).join(', ')}.`);

  return { dossier_id: d.dossier_id, niveau_demande, type_piece: d.type_piece as TypePiece, numero_piece: numero_piece.toUpperCase(), date_delivrance, date_expiration: d.date_expiration, documents };
}

const LIBELLES_DOCUMENT: Record<TypeDocumentKyc, string> = {
  PIECE_RECTO: 'recto de la pièce',
  PIECE_VERSO: 'verso de la pièce',
  SELFIE: 'selfie',
  JUSTIF_DOMICILE: 'justificatif de domicile',
};
