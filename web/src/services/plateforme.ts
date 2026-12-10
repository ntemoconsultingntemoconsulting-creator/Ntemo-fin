import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { db } from '../firebase/config';
import { ecrireAvecAudit, type TypeObjetAudit } from './audit';
import type { RegleCommission } from './commissions';
import { TAUX_TVA_PAR_DEFAUT, type Offre } from './offres';
import type { AvecId } from './referentielEmf';
import type { ReglesTontine } from './reglesTontine';

/**
 * Paramétrage de la plateforme (étape 3) : offres, commissions, fiscalité, documents légaux,
 * FAQ et annonces. Collections de premier niveau ; chaque écriture passe par le journal d'audit.
 */

// ---------- Contenus ----------

export const TYPES_DOCUMENT = ['CGU', 'CONFIDENTIALITE', 'REGLEMENT_TONTINE', 'REGLEMENT_COLLECTE'] as const;
export type TypeDocument = (typeof TYPES_DOCUMENT)[number];
/** Documents que le client accepte à l'inscription : sans leur version publiée, l'application n'ouvre pas l'inscription. */
export const DOCUMENTS_INSCRIPTION: readonly TypeDocument[] = ['CGU', 'CONFIDENTIALITE'];
export const LIBELLES_TYPE_DOCUMENT: Record<TypeDocument, string> = {
  CGU: 'Conditions générales d’utilisation',
  CONFIDENTIALITE: 'Politique de confidentialité',
  REGLEMENT_TONTINE: 'Règlement type des tontines',
  REGLEMENT_COLLECTE: 'Règlement des collectes',
};

export { MARQUE_A_COMPLETER, passagesACompleter } from './documentsLegaux.ts';

export type StatutDocument = 'BROUILLON' | 'PUBLIE' | 'ARCHIVE';
export const LIBELLES_STATUT_DOCUMENT: Record<StatutDocument, string> = {
  BROUILLON: 'Brouillon',
  PUBLIE: 'Publiée',
  ARCHIVE: 'Archivée',
};

/** Document légal versionné [KYC-08, TON-09]. Une version publiée est figée (firestore.rules). */
export interface DocumentLegal {
  type: TypeDocument;
  version: string;
  titre: string;
  contenu: string;
  statut: StatutDocument;
  /** AAAA-MM-JJ, obligatoire à la publication. */
  date_effet: string | null;
}

export const CATEGORIES_FAQ = ['COMPTE', 'EPARGNE', 'TONTINES', 'COLLECTES', 'SECURITE', 'FRAIS', 'AUTRE'] as const;
export type CategorieFaq = (typeof CATEGORIES_FAQ)[number];
export const LIBELLES_CATEGORIE_FAQ: Record<CategorieFaq, string> = {
  COMPTE: 'Mon compte',
  EPARGNE: 'Épargne et coffres',
  TONTINES: 'Tontines',
  COLLECTES: 'Cotisations et collectes',
  SECURITE: 'Sécurité',
  FRAIS: 'Frais et abonnements',
  AUTRE: 'Autre',
};

export const LANGUES = ['fr', 'ln', 'kg'] as const;
export type Langue = (typeof LANGUES)[number];
export const LIBELLES_LANGUE: Record<Langue, string> = { fr: 'Français', ln: 'Lingala', kg: 'Kituba' };

export interface QuestionFaq {
  categorie: CategorieFaq;
  question: string;
  reponse: string;
  langue: Langue;
  ordre: number;
  publie: boolean;
}

export const CIBLES_ANNONCE = ['TOUS', 'CLIENTS', 'PERSONNEL_EMF'] as const;
export type CibleAnnonce = (typeof CIBLES_ANNONCE)[number];
export const LIBELLES_CIBLE_ANNONCE: Record<CibleAnnonce, string> = {
  TOUS: 'Tout le monde',
  CLIENTS: 'Clients (application mobile)',
  PERSONNEL_EMF: 'Personnel des EMF',
};

export interface Annonce {
  titre: string;
  contenu: string;
  cible: CibleAnnonce;
  debut: string;
  fin: string | null;
  publiee: boolean;
}

export interface ParametresFiscaux {
  taux_tva: number;
}

/** Identité de NTÊMO portée sur les factures aux EMF [FAC-05] (parametres_plateforme/societe). */
export interface IdentiteSociete {
  raison_sociale: string;
  forme_juridique: string | null;
  adresse: string;
  ville: string;
  rccm: string;
  niu: string;
  telephone: string | null;
  email: string | null;
  coordonnees_bancaires: string | null;
  delai_paiement_jours: number;
}

// ---------- Accès aux données ----------

export const COLLECTIONS_PLATEFORME = {
  offres: { objet: 'OFFRE', creation: 'OFFRE_CREEE', modification: 'OFFRE_MODIFIEE' },
  regles_commission: { objet: 'REGLE_COMMISSION', creation: 'COMMISSION_REGLE_AJOUTEE', modification: 'COMMISSION_REGLE_MODIFIEE' },
  parametres_plateforme: { objet: 'PARAMETRES_PLATEFORME', creation: 'PARAMETRES_DEFINIS', modification: 'PARAMETRES_MODIFIES' },
  documents_legaux: { objet: 'DOCUMENT_LEGAL', creation: 'DOCUMENT_BROUILLON_CREE', modification: 'DOCUMENT_BROUILLON_MODIFIE' },
  faq: { objet: 'FAQ', creation: 'FAQ_AJOUTEE', modification: 'FAQ_MODIFIEE' },
  annonces: { objet: 'ANNONCE', creation: 'ANNONCE_AJOUTEE', modification: 'ANNONCE_MODIFIEE' },
} as const satisfies Record<string, { objet: TypeObjetAudit; creation: string; modification: string }>;

export type CollectionPlateforme = keyof typeof COLLECTIONS_PLATEFORME;

export interface TypesPlateforme {
  offres: Offre;
  regles_commission: RegleCommission;
  parametres_plateforme: ParametresFiscaux | IdentiteSociete | ReglesTontine;
  documents_legaux: DocumentLegal;
  faq: QuestionFaq;
  annonces: Annonce;
}

function base() {
  if (!db) throw new Error('Firebase non configuré');
  return db;
}

function sansMeta<T>(donnees: Record<string, unknown>): T {
  const copie = { ...donnees };
  delete copie.updated_at;
  delete copie.updated_by;
  delete copie.audit_id;
  return copie as T;
}

export async function listerPlateforme<C extends CollectionPlateforme>(nom: C): Promise<AvecId<TypesPlateforme[C]>[]> {
  const snap = await getDocs(collection(base(), nom));
  return snap.docs.map((d) => ({ ...sansMeta<TypesPlateforme[C]>(d.data()), id: d.id }));
}

export async function lireParametresFiscaux(): Promise<ParametresFiscaux & { defini: boolean }> {
  const snap = await getDoc(doc(base(), 'parametres_plateforme', 'fiscalite'));
  return snap.exists()
    ? { ...sansMeta<ParametresFiscaux>(snap.data()), defini: true }
    : { taux_tva: TAUX_TVA_PAR_DEFAUT, defini: false };
}

export async function lireIdentiteSociete(): Promise<IdentiteSociete | null> {
  const snap = await getDoc(doc(base(), 'parametres_plateforme', 'societe'));
  return snap.exists() ? sansMeta<IdentiteSociete>(snap.data()) : null;
}

/** Règles de tontine enregistrées, ou null si elles ne l'ont jamais été. */
export async function lireReglesTontine(): Promise<ReglesTontine | null> {
  const snap = await getDoc(doc(base(), 'parametres_plateforme', 'tontine'));
  return snap.exists() ? sansMeta<ReglesTontine>(snap.data()) : null;
}

/** L'objet visé par le journal : le TYPE pour un document légal (voir firestore.rules), l'identifiant sinon. */
function objetJournal<C extends CollectionPlateforme>(nom: C, id: string, donnees: TypesPlateforme[C]): string {
  return nom === 'documents_legaux' ? (donnees as DocumentLegal).type : id;
}

/** Crée (id null ou imposé) ou met à jour un élément, avec son entrée de journal. */
export async function enregistrerPlateforme<C extends CollectionPlateforme>(
  nom: C,
  id: string | null,
  donnees: TypesPlateforme[C],
  avant: TypesPlateforme[C] | null,
): Promise<string> {
  const desc = COLLECTIONS_PLATEFORME[nom];
  const ref = id ? doc(base(), nom, id) : doc(collection(base(), nom));
  await ecrireAvecAudit({
    action: avant ? desc.modification : desc.creation,
    objetType: desc.objet,
    objetId: objetJournal(nom, ref.id, donnees),
    avant: avant ? { id: ref.id, ...avant } : undefined,
    apres: { id: ref.id, ...donnees },
    ecritures: [{ ref, donnees: { ...donnees } }],
  });
  return ref.id;
}

/**
 * Publie une version de document : elle devient figée, et la version publiée précédente du même
 * type est archivée DANS LE MÊME LOT. Il n'y a donc jamais deux versions publiées en même temps.
 */
export async function publierDocument(
  brouillon: AvecId<DocumentLegal>,
  dateEffet: string,
  publieeActuelle: AvecId<DocumentLegal> | null,
): Promise<void> {
  const { id, ...doc_ } = brouillon;
  const publie: DocumentLegal = { ...doc_, statut: 'PUBLIE', date_effet: dateEffet };
  const ecritures = [{ ref: doc(base(), 'documents_legaux', id), donnees: { ...publie } }];
  if (publieeActuelle) {
    const { id: idAncienne, ...ancienne } = publieeActuelle;
    ecritures.push({ ref: doc(base(), 'documents_legaux', idAncienne), donnees: { ...ancienne, statut: 'ARCHIVE' } });
  }
  await ecrireAvecAudit({
    action: 'DOCUMENT_PUBLIE',
    objetType: 'DOCUMENT_LEGAL',
    objetId: brouillon.type,
    avant: publieeActuelle ? { version_publiee: publieeActuelle.version, id: publieeActuelle.id } : undefined,
    apres: { version_publiee: publie.version, id, date_effet: dateEffet },
    ecritures,
  });
}

/** Version suivante proposée : 1.0 → 2.0. */
export function versionSuivante(versions: readonly string[]): string {
  const majeures = versions.map((v) => parseInt(v, 10)).filter((n) => Number.isFinite(n));
  return `${(majeures.length ? Math.max(...majeures) : 0) + 1}.0`;
}
