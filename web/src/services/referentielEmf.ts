import { collection, doc, getDocs } from 'firebase/firestore';
import { db } from '../firebase/config';
import { ecrireAvecAudit, type TypeObjetAudit } from './audit';
import type { LigneFrais } from './frais';

/**
 * Référentiel d'un EMF (étape 2, partie 2) : frais, agences, comptes, conventions.
 * Sous-collections de emf/{code}. Rien ne se supprime : on désactive (actif = false)
 * ou on change le statut, pour garder l'historique lisible par un auditeur.
 */

export interface Agence {
  nom: string;
  ville: string;
  adresse: string | null;
  telephone: string | null;
  actif: boolean;
}

export const OPERATEURS_MM = ['MTN', 'AIRTEL'] as const;
export type OperateurMm = (typeof OPERATEURS_MM)[number];
export const LIBELLES_OPERATEUR: Record<OperateurMm, string> = { MTN: 'MTN MoMo', AIRTEL: 'Airtel Money' };

export const STATUTS_COMPTE_MARCHAND = ['EN_ATTENTE_CONTRAT', 'ACTIF', 'SUSPENDU'] as const;
export type StatutCompteMarchand = (typeof STATUTS_COMPTE_MARCHAND)[number];
export const LIBELLES_STATUT_MARCHAND: Record<StatutCompteMarchand, string> = {
  EN_ATTENTE_CONTRAT: 'Contrat en attente',
  ACTIF: 'Actif',
  SUSPENDU: 'Suspendu',
};

/** Compte marchand ouvert AU NOM DE L'EMF chez l'opérateur [7.2]. Aucun secret n'est stocké ici. */
export interface CompteMarchand {
  operateur: OperateurMm;
  numero_marchand: string;
  nom_titulaire: string;
  /** Référence vers le coffre-fort de secrets (SFD-03), jamais la clé elle-même. */
  ref_secret_coffre: string | null;
  /** En dessous : alerte de réapprovisionnement. Au-dessus : remontée vers la banque (SFD-07). */
  seuil_liquidite_bas: number;
  seuil_liquidite_haut: number;
  statut: StatutCompteMarchand;
}

export interface CompteBancaire {
  banque: string;
  intitule: string;
  numero_compte: string;
  actif: boolean;
}

export const MODES_LICENCE = ['AUCUNE', 'FORFAIT', 'VOLUME', 'MIXTE'] as const;
export type ModeLicence = (typeof MODES_LICENCE)[number];
export const LIBELLES_MODE_LICENCE: Record<ModeLicence, string> = {
  AUCUNE: 'Pas de licence',
  FORFAIT: 'Forfait mensuel',
  VOLUME: 'Prix par client actif',
  MIXTE: 'Forfait + prix par client',
};

export const STATUTS_CONVENTION = ['BROUILLON', 'SIGNEE', 'RESILIEE'] as const;
export type StatutConvention = (typeof STATUTS_CONVENTION)[number];
export const LIBELLES_STATUT_CONVENTION: Record<StatutConvention, string> = {
  BROUILLON: 'Brouillon',
  SIGNEE: 'Signée',
  RESILIEE: 'Résiliée',
};

/** Convention NTÊMO–EMF [7.5, FAC-04, FAC-05]. Dates au format AAAA-MM-JJ. */
export interface Convention {
  reference: string;
  date_debut: string;
  date_fin: string | null;
  /** Part des commissions (tontines, collectes) qui revient à NTÊMO ; le reste va à l'EMF. */
  part_ntemo_commission_pct: number;
  licence_mode: ModeLicence;
  licence_forfait_mensuel: number;
  licence_prix_par_client: number;
  statut: StatutConvention;
  document_reference: string | null;
  notes: string | null;
}

/** Description de chaque sous-collection : nom Firestore, type de journal, libellés d'action. */
export const SOUS_COLLECTIONS = {
  grilles_frais: { objet: 'EMF_FRAIS', creation: 'EMF_FRAIS_AJOUTE', modification: 'EMF_FRAIS_MODIFIE' },
  agences: { objet: 'EMF_AGENCE', creation: 'EMF_AGENCE_AJOUTEE', modification: 'EMF_AGENCE_MODIFIEE' },
  comptes_marchands: {
    objet: 'EMF_COMPTE_MARCHAND',
    creation: 'EMF_COMPTE_MARCHAND_AJOUTE',
    modification: 'EMF_COMPTE_MARCHAND_MODIFIE',
  },
  comptes_bancaires: {
    objet: 'EMF_COMPTE_BANCAIRE',
    creation: 'EMF_COMPTE_BANCAIRE_AJOUTE',
    modification: 'EMF_COMPTE_BANCAIRE_MODIFIE',
  },
  conventions: { objet: 'EMF_CONVENTION', creation: 'EMF_CONVENTION_AJOUTEE', modification: 'EMF_CONVENTION_MODIFIEE' },
} as const satisfies Record<string, { objet: TypeObjetAudit; creation: string; modification: string }>;

export type SousCollection = keyof typeof SOUS_COLLECTIONS;

export interface TypesSousCollection {
  grilles_frais: LigneFrais;
  agences: Agence;
  comptes_marchands: CompteMarchand;
  comptes_bancaires: CompteBancaire;
  conventions: Convention;
}

export type AvecId<T> = T & { id: string };

function base() {
  if (!db) throw new Error('Firebase non configuré');
  return db;
}

/** Champs techniques retirés à la lecture (ils sont réécrits à chaque enregistrement). */
function sansMeta<T>(donnees: Record<string, unknown>): T {
  const copie = { ...donnees };
  delete copie.updated_at;
  delete copie.updated_by;
  delete copie.audit_id;
  return copie as T;
}

export async function listerSousCollection<C extends SousCollection>(
  code: string,
  nom: C,
): Promise<AvecId<TypesSousCollection[C]>[]> {
  const snap = await getDocs(collection(base(), 'emf', code, nom));
  return snap.docs.map((d) => ({ ...sansMeta<TypesSousCollection[C]>(d.data()), id: d.id }));
}

/**
 * Crée (id null, sauf identifiant imposé) ou met à jour un élément, avec son entrée de journal.
 * `avant` = l'élément tel qu'il était (null pour une création).
 */
export async function enregistrerSousCollection<C extends SousCollection>(
  code: string,
  nom: C,
  id: string | null,
  donnees: TypesSousCollection[C],
  avant: TypesSousCollection[C] | null,
): Promise<void> {
  const desc = SOUS_COLLECTIONS[nom];
  const ref = id ? doc(base(), 'emf', code, nom, id) : doc(collection(base(), 'emf', code, nom));
  await ecrireAvecAudit({
    action: avant ? desc.modification : desc.creation,
    objetType: desc.objet,
    objetId: code,
    avant: avant ? { id: ref.id, ...avant } : undefined,
    apres: { id: ref.id, ...donnees },
    ecritures: [{ ref, donnees: { ...donnees } }],
  });
}

/** Retire l'identifiant avant de comparer ou d'enregistrer. */
export function sansId<T>(element: AvecId<T>): T {
  const copie: Record<string, unknown> = { ...element };
  delete copie.id;
  return copie as T;
}

// ---------- Contrôles métier (mêmes règles que firestore.rules, messages lisibles) ----------

export const MOTIF_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const vide = (v: string | null | undefined) => !v || !v.trim();
const entierPositif = (v: number) => Number.isInteger(v) && v >= 0;

export function validerLigneFrais(l: LigneFrais): Record<string, string> {
  const e: Record<string, string> = {};
  if (l.mode === 'FIXE' && !entierPositif(l.valeur)) e.valeur = 'Montant entier positif en FCFA.';
  if (l.mode === 'POURCENTAGE' && !(l.valeur >= 0 && l.valeur <= 100)) e.valeur = 'Taux entre 0 et 100.';
  if (l.minimum !== null && !entierPositif(l.minimum)) e.minimum = 'Entier positif ou vide.';
  if (l.maximum !== null && !entierPositif(l.maximum)) e.maximum = 'Entier positif ou vide.';
  if (l.minimum !== null && l.maximum !== null && l.minimum > l.maximum) e.maximum = 'Doit être ≥ au minimum.';
  if (!entierPositif(l.tranche_min)) e.tranche_min = 'Entier positif.';
  if (l.tranche_max !== null && !(Number.isInteger(l.tranche_max) && l.tranche_max > l.tranche_min)) {
    e.tranche_max = 'Doit être supérieur au début de tranche, ou vide (sans limite).';
  }
  return e;
}

export function validerAgence(a: Agence): Record<string, string> {
  const e: Record<string, string> = {};
  if (a.nom.trim().length < 2) e.nom = 'Obligatoire.';
  if (vide(a.ville)) e.ville = 'Obligatoire.';
  return e;
}

export function validerCompteMarchand(c: CompteMarchand): Record<string, string> {
  const e: Record<string, string> = {};
  if (c.numero_marchand.trim().length < 3) e.numero_marchand = 'Obligatoire (3 caractères minimum).';
  if (c.nom_titulaire.trim().length < 2) e.nom_titulaire = 'Obligatoire : le compte est au nom de l’EMF.';
  if (!entierPositif(c.seuil_liquidite_bas)) e.seuil_liquidite_bas = 'Montant entier positif.';
  if (!entierPositif(c.seuil_liquidite_haut)) e.seuil_liquidite_haut = 'Montant entier positif.';
  else if (c.seuil_liquidite_bas >= c.seuil_liquidite_haut) e.seuil_liquidite_haut = 'Doit être supérieur au seuil bas.';
  if (c.ref_secret_coffre && /^(sk_|pk_|eyJ)|-----BEGIN|[A-Za-z0-9+=]{40,}/.test(c.ref_secret_coffre)) {
    e.ref_secret_coffre = 'Ceci ressemble à une clé. N’indiquez que la référence (le nom) du secret, jamais sa valeur.';
  }
  return e;
}

export function validerCompteBancaire(c: CompteBancaire): Record<string, string> {
  const e: Record<string, string> = {};
  if (c.banque.trim().length < 2) e.banque = 'Obligatoire.';
  if (c.intitule.trim().length < 2) e.intitule = 'Obligatoire.';
  if (c.numero_compte.trim().length < 5) e.numero_compte = 'Numéro de compte ou RIB (5 caractères minimum).';
  return e;
}

export function validerConvention(c: Convention): Record<string, string> {
  const e: Record<string, string> = {};
  if (vide(c.reference)) e.reference = 'Obligatoire.';
  if (!MOTIF_DATE.test(c.date_debut)) e.date_debut = 'Date obligatoire.';
  if (c.date_fin && !(MOTIF_DATE.test(c.date_fin) && c.date_fin > c.date_debut)) e.date_fin = 'Doit être après la date de début.';
  if (!(c.part_ntemo_commission_pct >= 0 && c.part_ntemo_commission_pct <= 100)) e.part_ntemo_commission_pct = 'Entre 0 et 100 %.';
  if (!entierPositif(c.licence_forfait_mensuel)) e.licence_forfait_mensuel = 'Montant entier positif.';
  if (!entierPositif(c.licence_prix_par_client)) e.licence_prix_par_client = 'Montant entier positif.';
  return e;
}

/** Aujourd'hui à Brazzaville, au format AAAA-MM-JJ. */
export function aujourdhui(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Brazzaville' }).format(new Date());
}

/** La convention signée en vigueur aujourd'hui, ou null. Signale aussi les chevauchements. */
export function conventionEnVigueur(conventions: readonly Convention[]): { active: Convention | null; conflit: boolean } {
  const jour = aujourdhui();
  const enVigueur = conventions.filter(
    (c) => c.statut === 'SIGNEE' && c.date_debut <= jour && (c.date_fin === null || c.date_fin >= jour),
  );
  return { active: enVigueur[0] ?? null, conflit: enVigueur.length > 1 };
}
