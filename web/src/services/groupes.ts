import { collection, doc, getDoc, getDocs, orderBy, query, where, type Timestamp } from 'firebase/firestore';
import { db } from '../firebase/config';
import type { Frequence, MembreTontine, Paiement } from './moteurTontine';

/**
 * Tontines et collectes (étape 6), en lecture. Créées par l'application mobile ; les paiements
 * sont le reflet des opérations du registre financier, écrits par le serveur.
 */

export const LIBELLES_FREQUENCE: Record<Frequence, string> = {
  HEBDOMADAIRE: 'Hebdomadaire',
  QUINZAINE: 'Tous les 15 jours',
  MENSUELLE: 'Mensuelle',
};

export type StatutTontine = 'RECRUTEMENT' | 'EN_COURS' | 'SUSPENDUE' | 'TERMINEE' | 'ANNULEE';
export const LIBELLES_STATUT_TONTINE: Record<StatutTontine, string> = {
  RECRUTEMENT: 'Recrutement',
  EN_COURS: 'En cours',
  SUSPENDUE: 'Suspendue',
  TERMINEE: 'Terminée',
  ANNULEE: 'Annulée',
};

export interface MembreTontineDetail extends MembreTontine {
  telephone: string | null;
}

export interface Tontine {
  id: string;
  emf_id: string;
  nom: string;
  description: string | null;
  createur_uid: string;
  createur_nom: string;
  montant_cotisation: number;
  frequence: Frequence;
  /** Fixée au démarrage par le créateur ; null tant que la tontine recrute (ou si elle a été annulée avant). */
  date_debut: string | null;
  mode_ordre: 'FIXE' | 'TIRAGE';
  graine_tirage: string | null;
  montant_garantie: number;
  taux_commission: number;
  penalite_retard: number;
  delai_grace_jours: number;
  statut: StatutTontine;
  membres: MembreTontineDetail[];
  membres_uids: string[];
  /** Membres qui ont activé le prélèvement automatique de leurs cotisations (avec leur PIN). */
  prelevement_auto_uids?: string[];
  /** Membres déjà servis signalés par le système pour retards répétés (non excluables). */
  cas_emf?: { uid: string; nom: string; incidents: number; le: string }[];
  created_at: Timestamp | null;
}

export type CategorieCollecte = 'MARIAGE' | 'DEUIL' | 'EGLISE' | 'ASSOCIATION' | 'PROJET' | 'URGENCE';
export const LIBELLES_CATEGORIE_COLLECTE: Record<CategorieCollecte, string> = {
  MARIAGE: 'Mariage',
  DEUIL: 'Deuil',
  EGLISE: 'Église',
  ASSOCIATION: 'Association',
  PROJET: 'Projet',
  URGENCE: 'Urgence',
};
export type StatutCollecte = 'OUVERTE' | 'CLOTUREE' | 'SOLDEE' | 'ANNULEE';
export const LIBELLES_STATUT_COLLECTE: Record<StatutCollecte, string> = {
  OUVERTE: 'Ouverte',
  CLOTUREE: 'Clôturée',
  SOLDEE: 'Soldée',
  ANNULEE: 'Annulée',
};

export interface Collecte {
  id: string;
  emf_id: string;
  titre: string;
  description: string | null;
  categorie: CategorieCollecte;
  createur_uid: string;
  createur_nom: string;
  montant_objectif: number | null;
  date_cloture: string | null;
  taux_commission: number;
  statut: StatutCollecte;
  tresorier: { uid: string; nom: string };
  validateur: { uid: string; nom: string };
  membres_uids: string[];
  created_at: Timestamp | null;
}

/**
 * Contribution visible des membres. Si elle est anonyme, le serveur n'y enregistre NI nom NI
 * identifiant (contributeur_uid null, nom « Anonyme ») : l'identité reste dans le registre de l'EMF.
 */
export interface Contribution {
  id: string;
  contributeur_uid: string | null;
  nom: string;
  montant: number;
  date: string;
  anonyme: boolean;
}

export type StatutRetraitCollecte = 'DEMANDE' | 'VALIDE_TRESORIER' | 'VALIDE' | 'REJETE' | 'EXECUTE';
export const LIBELLES_STATUT_RETRAIT: Record<StatutRetraitCollecte, string> = {
  DEMANDE: 'Demandé',
  VALIDE_TRESORIER: 'Validé par le trésorier',
  VALIDE: 'Double validation faite',
  REJETE: 'Rejeté',
  EXECUTE: 'Payé',
};

export interface RetraitCollecte {
  id: string;
  montant: number;
  commission: number;
  motif: string;
  beneficiaire: string;
  statut: StatutRetraitCollecte;
  validations: { uid: string; nom: string; role: 'TRESORIER' | 'VALIDATEUR'; date: string }[];
  date: string;
}

function base() {
  if (!db) throw new Error('Firebase non configuré');
  return db;
}
const avecId = <T,>(id: string, d: Record<string, unknown>) => ({ ...(d as Omit<T, 'id'>), id }) as T;

export async function tontinesDeLEmf(emfId: string): Promise<Tontine[]> {
  const snap = await getDocs(query(collection(base(), 'tontines'), where('emf_id', '==', emfId)));
  return snap.docs.map((d) => avecId<Tontine>(d.id, d.data()));
}

/** Tontines dont un client est membre (litiges de tontine, côté support). */
export async function tontinesDuClient(uid: string): Promise<Tontine[]> {
  const snap = await getDocs(query(collection(base(), 'tontines'), where('membres_uids', 'array-contains', uid)));
  return snap.docs.map((d) => avecId<Tontine>(d.id, d.data()));
}

export async function lireTontine(id: string): Promise<Tontine | null> {
  const snap = await getDoc(doc(base(), 'tontines', id));
  return snap.exists() ? avecId<Tontine>(snap.id, snap.data()) : null;
}

export async function paiementsTontine(id: string): Promise<Paiement[]> {
  const snap = await getDocs(query(collection(base(), 'tontines', id, 'paiements'), orderBy('date')));
  return snap.docs.map((d) => d.data() as Paiement);
}

export async function collectesDeLEmf(emfId: string): Promise<Collecte[]> {
  const snap = await getDocs(query(collection(base(), 'collectes'), where('emf_id', '==', emfId)));
  return snap.docs.map((d) => avecId<Collecte>(d.id, d.data()));
}

export async function lireCollecte(id: string): Promise<{ collecte: Collecte; contributions: Contribution[]; retraits: RetraitCollecte[] } | null> {
  const snap = await getDoc(doc(base(), 'collectes', id));
  if (!snap.exists()) return null;
  const [c, r] = await Promise.all([
    getDocs(query(collection(base(), 'collectes', id, 'contributions'), orderBy('date', 'desc'))),
    getDocs(query(collection(base(), 'collectes', id, 'retraits'), orderBy('date', 'desc'))),
  ]);
  return {
    collecte: avecId<Collecte>(snap.id, snap.data()),
    contributions: c.docs.map((d) => avecId<Contribution>(d.id, d.data())),
    retraits: r.docs.map((d) => avecId<RetraitCollecte>(d.id, d.data())),
  };
}

/**
 * Noms des tontines et collectes (identifiant → nom), pour afficher les groupes cités par le registre.
 * Avec un EMF : ses groupes ; sans : tous ceux que le rôle permet de lire. Ce qui est refusé est ignoré.
 */
export async function nomsDesGroupes(emfId?: string): Promise<Record<string, string>> {
  const lire = (nom: 'tontines' | 'collectes') =>
    getDocs(emfId ? query(collection(base(), nom), where('emf_id', '==', emfId)) : collection(base(), nom))
      .then((s) => s.docs.map((d) => [d.id, String(d.data().nom ?? d.data().titre ?? d.id)] as const))
      .catch(() => []);
  const [t, c] = await Promise.all([lire('tontines'), lire('collectes')]);
  return Object.fromEntries([...t, ...c]);
}
