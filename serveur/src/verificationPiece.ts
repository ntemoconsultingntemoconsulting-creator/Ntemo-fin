/**
 * Vérification automatique des photos d'un dossier d'identité (KYC).
 *
 * Deux contrôles s'ajoutent à l'examen de l'agent de l'EMF, qui reste seul à décider :
 * 1. le téléphone lit la pièce au moment de la photo (ML Kit) et joint son résultat au dossier
 *    (`controles_appareil`, indicatif : il vient de l'appareil du client) ;
 * 2. le serveur relit les photos déposées avec Google Cloud Vision (texte et visages) et compare
 *    avec ce que le client a saisi : numéro, nom, prénoms, dates de naissance, de délivrance et
 *    d'expiration (`verification_auto`).
 *
 * Ces contrôles écartent les erreurs et les photos qui ne sont pas une pièce (paysage, capture
 * d'écran d'autre chose, pièce d'une autre personne). Ils ne prouvent pas qu'une pièce est
 * authentique (photocopie couleur, faux document) et ne comparent pas le visage du selfie à celui
 * de la pièce : ce jugement reste celui de l'agent.
 *
 * Seuls des indicateurs (vrai/faux, nombres) sont gardés : le texte lu sur la pièce n'est pas stocké.
 * Les règles de reconnaissance sont les mêmes que sur le téléphone (mobile/lib/services/controle_piece.dart).
 */

/** Majuscules sans accents, pour comparer des textes lus sur une pièce. */
export function normaliser(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
}

/** Mots que l'on trouve sur les pièces acceptées, en français et en anglais. */
export const MOTS_PIECE = [
  'REPUBLIQUE', 'CONGO', 'CONGOLAISE', 'CARTE', 'IDENTITE', 'NATIONALE', 'PASSEPORT', 'PASSPORT', 'CONSULAIRE',
  'PERMIS', 'CONDUIRE', 'REFUGIE', 'NOM', 'PRENOM', 'SURNAME', 'GIVEN', 'NAISSANCE', 'BIRTH', 'SEXE', 'SEX',
  'NATIONALITE', 'NATIONALITY', 'DELIVR', 'EXPIR', 'VALID', 'SIGNATURE', 'TITULAIRE', 'AUTORITE', 'AUTHORITY',
  'TAILLE', 'ADRESSE', 'DOMICILE', 'PROFESSION', 'LIEU', 'DATE', 'NUMERO', 'HCR', 'UNHCR',
] as const;

export function motsReconnus(texte: string): Set<string> {
  const t = normaliser(texte);
  return new Set(MOTS_PIECE.filter((m) => new RegExp(`(^|[^A-Z])${m}`).test(t)));
}

/** Bande lisible par machine (MRZ) : lignes de lettres, chiffres et chevrons « < ». */
export function contientMrz(texte: string): boolean {
  return normaliser(texte)
    .replace(/ /g, '')
    .split('\n')
    .some((l) => /^[A-Z0-9<]{25,}$/.test(l) && (l.match(/</g)?.length ?? 0) >= 3);
}

const compact = (s: string) => normaliser(s).replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/I/g, '1');

/** Le numéro saisi apparaît-il sur la pièce ? (séparateurs ignorés, O/0 et I/1 confondus) */
export function numeroPresent(texte: string, numero: string | null | undefined): boolean {
  if (!numero) return false;
  const n = compact(numero);
  return n.length >= 4 && compact(texte).includes(n);
}

/** Part des mots (3 lettres ou plus) de [nom] présents sur la pièce : 0 si aucun, 1 si tous. */
export function partDuNom(texte: string, nom: string | null | undefined): number {
  if (!nom) return 0;
  const t = normaliser(texte);
  const mots = normaliser(nom).split(/[^A-Z]+/).filter((m) => m.length >= 3);
  if (!mots.length) return 0;
  return mots.filter((m) => new RegExp(`(^|[^A-Z])${m}([^A-Z]|$)`).test(t)).length / mots.length;
}

/**
 * La date de naissance (AAAA-MM-JJ) apparaît-elle sur la pièce ? Formats reconnus : 12/03/1990,
 * 12.03.1990, 12-03-1990, 12 03 1990, 1990-03-12 et, dans la MRZ, 900312.
 */
export function datePresente(texte: string, iso: string | null | undefined): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  if (!m) return false;
  const [, a, mo, j] = m;
  const t = normaliser(texte);
  const formes = [`${j}${mo}${a}`, `${a}${mo}${j}`];
  const chiffres = t.replace(/[\s./-]/g, '');
  if (formes.some((f) => chiffres.includes(f))) return true;
  // MRZ : date sur six chiffres (AAMMJJ) suivie de son chiffre de contrôle.
  return t.replace(/ /g, '').split('\n').some((l) => l.includes('<') && l.includes(`${a.slice(2)}${mo}${j}`));
}

export interface LecturePiece {
  reconnue: boolean;
  numero_lu: boolean;
  nom_lu: boolean;
  prenoms_lus: boolean;
  naissance_lue: boolean;
  /** Dates de délivrance et d'expiration saisies, retrouvées sur la pièce (null : non saisie). */
  delivrance_lue?: boolean | null;
  expiration_lue?: boolean | null;
  mrz: boolean;
  visages: number;
  mots: number;
}

/** Décide si le texte et les visages lus ressemblent à la face demandée d'une pièce d'identité. */
export function analyserPiece(p: {
  texte: string;
  visages: number;
  recto: boolean;
  numero?: string | null;
  nom?: string | null;
  prenoms?: string | null;
  naissance?: string | null;
  delivrance?: string | null;
  expiration?: string | null;
}): LecturePiece {
  const mots = motsReconnus(p.texte).size;
  const lignes = p.texte.split('\n').filter((l) => l.trim().length >= 3).length;
  const mrz = contientMrz(p.texte);
  const numero_lu = numeroPresent(p.texte, p.numero);
  const nom_lu = partDuNom(p.texte, p.nom) > 0;
  const prenoms_lus = partDuNom(p.texte, p.prenoms) > 0;
  const visage = p.visages > 0;
  const texteDePiece = mots >= 2 || numero_lu || (nom_lu && mots >= 1);
  const reconnue = p.recto ? (visage || mrz) && (texteDePiece || mrz) && lignes >= 3 : mrz || (texteDePiece && lignes >= 3);
  return {
    reconnue,
    numero_lu,
    nom_lu,
    prenoms_lus,
    naissance_lue: datePresente(p.texte, p.naissance),
    delivrance_lue: p.delivrance ? datePresente(p.texte, p.delivrance) : null,
    expiration_lue: p.expiration ? datePresente(p.texte, p.expiration) : null,
    mrz,
    visages: p.visages,
    mots,
  };
}

// ---------------------------------------------------------------- Contrôles envoyés par le téléphone

export type TypePhoto = 'PIECE_RECTO' | 'PIECE_VERSO' | 'SELFIE' | 'JUSTIF_DOMICILE';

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

/**
 * Garde seulement les indicateurs attendus (booléens et petits entiers) des contrôles envoyés par
 * le téléphone : une valeur inattendue est ignorée, pas recopiée dans le dossier.
 */
export function nettoyerControlesAppareil(brut: unknown): Partial<Record<TypePhoto, ControleAppareil>> {
  const sortie: Partial<Record<TypePhoto, ControleAppareil>> = {};
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) return sortie;
  const entier = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 50 ? v : undefined);
  for (const type of ['PIECE_RECTO', 'PIECE_VERSO', 'SELFIE'] as const) {
    const o = (brut as Record<string, unknown>)[type];
    if (!o || typeof o !== 'object' || typeof (o as Record<string, unknown>).reconnue !== 'boolean') continue;
    const x = o as Record<string, unknown>;
    const c: ControleAppareil = { reconnue: x.reconnue as boolean, essais: entier(x.essais) ?? 1 };
    for (const k of ['numero_lu', 'nom_lu', 'mrz', 'visage', 'clignement'] as const) {
      if (typeof x[k] === 'boolean') c[k] = x[k] as boolean;
    }
    const visages = entier(x.visages);
    if (visages !== undefined) c.visages = visages;
    sortie[type] = c;
  }
  return sortie;
}

// ---------------------------------------------------------------- Synthèse pour l'agent

export interface VerificationAuto {
  statut: 'FAIT' | 'INDISPONIBLE' | 'ERREUR';
  message?: string;
  recto?: LecturePiece;
  verso?: LecturePiece;
  selfie?: { visages: number; floue: boolean };
  /** Points à regarder de près, en phrases courtes, du plus important au moins important. */
  alertes: string[];
}

/** Ce que Cloud Vision renvoie pour une image (sous-ensemble utilisé). */
export interface ReponseVision {
  fullTextAnnotation?: { text?: string };
  textAnnotations?: { description?: string }[];
  faceAnnotations?: { blurredLikelihood?: string; detectionConfidence?: number }[];
  error?: { code?: number; message?: string };
}

export const texteVision = (r: ReponseVision | undefined) => r?.fullTextAnnotation?.text ?? r?.textAnnotations?.[0]?.description ?? '';
const visagesVision = (r: ReponseVision | undefined) => (r?.faceAnnotations ?? []).filter((f) => (f.detectionConfidence ?? 1) >= 0.5).length;
const floue = (r: ReponseVision | undefined) => (r?.faceAnnotations ?? []).some((f) => f.blurredLikelihood === 'LIKELY' || f.blurredLikelihood === 'VERY_LIKELY');

/**
 * Compare les lectures de Cloud Vision avec ce que le client a saisi et avec les contrôles du
 * téléphone, et dresse la liste des alertes pour l'agent.
 */
export function syntheseVerification(p: {
  typePiece: string;
  numero: string;
  nom: string | null;
  prenoms: string | null;
  naissance: string | null;
  delivrance?: string | null;
  expiration?: string | null;
  recto?: ReponseVision;
  verso?: ReponseVision;
  selfie?: ReponseVision;
  appareil?: Partial<Record<TypePhoto, ControleAppareil>>;
}): VerificationAuto {
  const alertes: string[] = [];
  const attendu = { numero: p.numero, nom: p.nom, prenoms: p.prenoms, naissance: p.naissance, delivrance: p.delivrance, expiration: p.expiration };
  const recto = p.recto ? analyserPiece({ texte: texteVision(p.recto), visages: visagesVision(p.recto), recto: true, ...attendu }) : undefined;
  const verso = p.verso ? analyserPiece({ texte: texteVision(p.verso), visages: 0, recto: false, ...attendu }) : undefined;
  const selfie = p.selfie ? { visages: visagesVision(p.selfie), floue: floue(p.selfie) } : undefined;

  if (recto && !recto.reconnue) alertes.push('Le recto ne ressemble pas à une pièce d’identité.');
  if (verso && !verso.reconnue) alertes.push('Le verso ne ressemble pas à une pièce d’identité.');
  const faces = [recto, verso].filter((x): x is LecturePiece => !!x);
  if (faces.length && !faces.some((f) => f.numero_lu)) alertes.push('Le numéro saisi n’a pas été trouvé sur la pièce.');
  if (faces.length && p.nom && !faces.some((f) => f.nom_lu)) alertes.push('Le nom saisi n’a pas été trouvé sur la pièce.');
  if (faces.length && p.prenoms && !faces.some((f) => f.prenoms_lus)) alertes.push('Les prénoms saisis n’ont pas été trouvés sur la pièce.');
  if (faces.length && p.naissance && !faces.some((f) => f.naissance_lue)) alertes.push('La date de naissance n’a pas été trouvée sur la pièce.');
  if (faces.length && p.expiration && !faces.some((f) => f.expiration_lue)) alertes.push('La date d’expiration saisie n’a pas été trouvée sur la pièce.');
  if (faces.length && p.delivrance && !faces.some((f) => f.delivrance_lue)) alertes.push('La date de délivrance saisie n’a pas été trouvée sur la pièce.');
  if (recto && recto.visages === 0) alertes.push('Aucun visage détecté sur le recto.');
  if (selfie?.visages === 0) alertes.push('Aucun visage détecté sur le selfie.');
  if (selfie && selfie.visages > 1) alertes.push('Plusieurs visages sur le selfie.');
  if (selfie?.floue) alertes.push('Le selfie est flou.');

  const a = p.appareil ?? {};
  for (const [type, libelle] of [['PIECE_RECTO', 'le recto'], ['PIECE_VERSO', 'le verso']] as const) {
    if (a[type]?.reconnue === false) alertes.push(`Le téléphone n’a pas reconnu ${libelle} (envoyé après ${a[type]!.essais} essais).`);
  }
  if (a.SELFIE && a.SELFIE.clignement === false) alertes.push('Selfie pris sans le clignement des yeux demandé.');

  return { statut: 'FAIT', ...(recto && { recto }), ...(verso && { verso }), ...(selfie && { selfie }), alertes };
}

/** Message pour l'agent quand Cloud Vision ne répond pas (API non activée, quota…). */
export function messageIndisponible(code: number | undefined, message: string | undefined): string {
  if (code === 403 && /disabled|not been used|SERVICE_DISABLED/i.test(message ?? '')) {
    return 'Lecture automatique indisponible : l’API Cloud Vision n’est pas activée sur le projet.';
  }
  if (code === 429) return 'Lecture automatique indisponible : quota Cloud Vision atteint.';
  return 'Lecture automatique indisponible pour le moment.';
}
