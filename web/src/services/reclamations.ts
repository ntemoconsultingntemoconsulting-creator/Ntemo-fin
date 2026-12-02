import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, db, storage } from '../firebase/config';
import { controlerPieces, nomStockage, numeroReclamation, STATUT_APRES, type Action, type StatutReclamation } from './reclamationsRegles';

/**
 * Réclamations et litiges (étape 8) [SUP-02..05]. Chaque changement d'état est inscrit dans le
 * fil de la réclamation (message « événement »), dans le même lot : l'historique est complet.
 */

export const CATEGORIES_RECLAMATION = ['OPERATION', 'TONTINE_LITIGE', 'COLLECTE', 'COMPTE_KYC', 'ABONNEMENT', 'SECURITE_FRAUDE', 'AUTRE'] as const;
export type CategorieReclamation = (typeof CATEGORIES_RECLAMATION)[number];
export const LIBELLES_CATEGORIE: Record<CategorieReclamation, string> = {
  OPERATION: 'Opération (dépôt, retrait)',
  TONTINE_LITIGE: 'Litige de tontine',
  COLLECTE: 'Cotisation / collecte',
  COMPTE_KYC: 'Compte et identité',
  ABONNEMENT: 'Abonnement et frais',
  SECURITE_FRAUDE: 'Sécurité / fraude',
  AUTRE: 'Autre',
};

export const PRIORITES = ['NORMALE', 'HAUTE', 'URGENTE'] as const;
export type Priorite = (typeof PRIORITES)[number];
export const LIBELLES_PRIORITE: Record<Priorite, string> = { NORMALE: 'Normale', HAUTE: 'Haute', URGENTE: 'Urgente' };

export const CANAUX = ['TELEPHONE', 'WHATSAPP', 'AGENCE', 'EMAIL', 'APP'] as const;
export type Canal = (typeof CANAUX)[number];
export const LIBELLES_CANAL: Record<Canal, string> = {
  TELEPHONE: 'Téléphone',
  WHATSAPP: 'WhatsApp',
  AGENCE: 'En agence',
  EMAIL: 'E-mail',
  APP: 'Application',
};

export const LIBELLES_STATUT: Record<StatutReclamation, string> = {
  OUVERTE: 'Ouverte',
  EN_COURS: 'En cours',
  ATTENTE_CLIENT: 'Attente du client',
  ESCALADEE_EMF: 'Escaladée à l’EMF',
  RESOLUE: 'Résolue',
  REJETEE: 'Rejetée',
  CLOTUREE: 'Clôturée',
};

export interface Reclamation {
  id: string;
  numero: string;
  utilisateur_id: string;
  emf_id: string;
  client_nom: string;
  client_telephone: string | null;
  categorie: CategorieReclamation;
  priorite: Priorite;
  objet: string;
  description: string;
  reference_operation: string | null;
  /** Litige de tontine (SUP-05) : la tontine concernée, dont le client est membre. */
  tontine_id?: string | null;
  canal: Canal;
  statut: StatutReclamation;
  assigne_a: string | null;
  assigne_nom: string | null;
  escaladee_le: Timestamp | null;
  motif_escalade: string | null;
  reponse_emf: string | null;
  resolue_le: Timestamp | null;
  resolution: string | null;
  cree_par: string;
  created_at: Timestamp | null;
}

export type Visibilite = 'PUBLIC' | 'EQUIPE';

export interface MessageReclamation {
  id: string;
  auteur_type: 'CLIENT' | 'SUPPORT' | 'EMF';
  auteur_id: string;
  auteur_nom: string;
  contenu: string;
  visibilite: Visibilite;
  evenement: string | null;
  cree_le: Timestamp | null;
  /** Pièces jointes [SUP-02], déposées dans Storage sous reclamations/{id}/{message}/. */
  pieces?: PieceJointe[];
}

export interface PieceJointe {
  nom: string;
  chemin: string;
  type: string;
  taille: number;
}

function base() {
  if (!db) throw new Error('Firebase non configuré');
  return db;
}
function moi() {
  const uid = auth?.currentUser?.uid;
  if (!uid) throw new Error('Session expirée : reconnectez-vous.');
  return uid;
}
const versReclamation = (id: string, d: Record<string, unknown>) => ({ ...(d as Omit<Reclamation, 'id'>), id });

/** Toutes les réclamations (support NTÊMO), les plus récentes d'abord. */
export async function listerReclamations(): Promise<Reclamation[]> {
  const snap = await getDocs(query(collection(base(), 'reclamations'), orderBy('created_at', 'desc')));
  return snap.docs.map((d) => versReclamation(d.id, d.data()));
}

/** Réclamations escaladées à un EMF (seules visibles par lui). */
export async function reclamationsEscaladees(emfId: string): Promise<Reclamation[]> {
  const snap = await getDocs(query(collection(base(), 'reclamations'), where('emf_id', '==', emfId), where('escaladee_le', '!=', null)));
  return snap.docs.map((d) => versReclamation(d.id, d.data()));
}

export async function lireReclamation(id: string): Promise<Reclamation | null> {
  const snap = await getDoc(doc(base(), 'reclamations', id));
  return snap.exists() ? versReclamation(snap.id, snap.data()) : null;
}

export async function messages(id: string): Promise<MessageReclamation[]> {
  const snap = await getDocs(query(collection(base(), 'reclamations', id, 'messages'), orderBy('cree_le', 'asc')));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<MessageReclamation, 'id'>), id: d.id }));
}

export interface ClientRecherche {
  uid: string;
  emf_id: string;
  nom: string;
  prenoms: string;
  telephone: string;
}

/** Clients pour la recherche du support (nom ou téléphone). À paginer côté serveur au-delà du pilote. */
export async function clientsPourRecherche(): Promise<ClientRecherche[]> {
  const snap = await getDocs(collection(base(), 'utilisateurs'));
  return snap.docs.map((d) => {
    const x = d.data();
    return { uid: d.id, emf_id: x.emf_id, nom: x.nom, prenoms: x.prenoms, telephone: x.telephone };
  });
}

export const chiffres = (t: string) => t.replace(/\D/g, '');

/** Enregistre une réclamation reçue par le support (téléphone, WhatsApp, agence, e-mail). */
export async function creerReclamation(
  client: ClientRecherche,
  p: {
    categorie: CategorieReclamation;
    priorite: Priorite;
    objet: string;
    description: string;
    reference_operation: string | null;
    canal: Exclude<Canal, 'APP'>;
    tontine_id?: string | null;
  },
  auteurNom: string,
): Promise<string> {
  const uid = moi();
  const lot = writeBatch(base());
  const ref = doc(collection(base(), 'reclamations'));
  lot.set(ref, {
    numero: numeroReclamation(new Date(), ref.id),
    utilisateur_id: client.uid,
    emf_id: client.emf_id,
    client_nom: `${client.prenoms} ${client.nom}`,
    client_telephone: client.telephone ?? null,
    categorie: p.categorie,
    priorite: p.priorite,
    objet: p.objet.trim(),
    description: p.description.trim(),
    reference_operation: p.reference_operation?.trim() || null,
    ...(p.categorie === 'TONTINE_LITIGE' && p.tontine_id ? { tontine_id: p.tontine_id } : {}),
    canal: p.canal,
    statut: 'OUVERTE',
    assigne_a: null,
    assigne_nom: null,
    escaladee_le: null,
    motif_escalade: null,
    reponse_emf: null,
    resolue_le: null,
    resolution: null,
    cree_par: uid,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
    updated_by: uid,
  });
  lot.set(doc(collection(ref, 'messages')), {
    auteur_type: 'SUPPORT',
    auteur_id: uid,
    auteur_nom: auteurNom,
    contenu: `Réclamation enregistrée (${LIBELLES_CANAL[p.canal].toLowerCase()}).`,
    visibilite: 'PUBLIC',
    evenement: 'CREATION',
    cree_le: serverTimestamp(),
  });
  await lot.commit();
  return ref.id;
}

const TEXTE_EVENEMENT: Record<Action, string> = {
  PRENDRE_EN_CHARGE: 'Prise en charge',
  ATTENTE_CLIENT: 'En attente d’informations du client',
  REPRENDRE: 'Reprise du traitement',
  ESCALADER: 'Escaladée à l’EMF',
  RESOUDRE: 'Résolue',
  REJETER: 'Rejetée',
  CLOTURER: 'Clôturée',
  ROUVRIR: 'Rouverte',
};

/**
 * Applique une action du support et l'inscrit au fil. `texte` : motif d'escalade, résolution, motif
 * de rejet ou précision. La visibilité indique si le client verra ce texte.
 */
export async function appliquerAction(rec: Reclamation, action: Action, texte: string, visibilite: Visibilite, auteurNom: string): Promise<void> {
  const uid = moi();
  const statut = STATUT_APRES[action];
  const maj: Record<string, unknown> = { statut, updated_at: serverTimestamp(), updated_by: uid };
  if (action === 'PRENDRE_EN_CHARGE' || (action === 'REPRENDRE' && !rec.assigne_a)) {
    maj.assigne_a = uid;
    maj.assigne_nom = auteurNom;
  }
  if (action === 'ESCALADER') {
    maj.escaladee_le = serverTimestamp();
    maj.motif_escalade = texte.trim();
  }
  if (action === 'RESOUDRE' || action === 'REJETER') {
    maj.resolue_le = serverTimestamp();
    maj.resolution = texte.trim();
  }
  if (action === 'ROUVRIR') {
    maj.resolue_le = null;
    maj.resolution = null;
  }
  const lot = writeBatch(base());
  const ref = doc(base(), 'reclamations', rec.id);
  lot.update(ref, maj);
  lot.set(doc(collection(ref, 'messages')), {
    auteur_type: 'SUPPORT',
    auteur_id: uid,
    auteur_nom: auteurNom,
    contenu: texte.trim() ? `${TEXTE_EVENEMENT[action]} : ${texte.trim()}` : TEXTE_EVENEMENT[action],
    // L'escalade est une affaire interne : le client voit seulement que le dossier est transmis.
    visibilite: action === 'ESCALADER' ? 'EQUIPE' : visibilite,
    evenement: action,
    cree_le: serverTimestamp(),
  });
  if (action === 'ESCALADER') {
    lot.set(doc(collection(ref, 'messages')), {
      auteur_type: 'SUPPORT',
      auteur_id: uid,
      auteur_nom: auteurNom,
      contenu: 'Votre réclamation a été transmise à votre établissement de microfinance pour vérification.',
      visibilite: 'PUBLIC',
      evenement: null,
      cree_le: serverTimestamp(),
    });
  }
  await lot.commit();
}

/**
 * Envoie un message, avec ses pièces jointes éventuelles. Les fichiers sont déposés d'abord, sous
 * l'identifiant du message à venir : une fois le message enregistré, storage.rules interdit d'en ajouter.
 */
export async function envoyerMessage(
  recId: string,
  contenu: string,
  visibilite: Visibilite,
  auteur: { type: 'SUPPORT' | 'EMF'; nom: string },
  fichiers: readonly File[] = [],
): Promise<void> {
  const probleme = controlerPieces(fichiers);
  if (probleme) throw new Error(probleme);
  const refMessage = doc(collection(base(), 'reclamations', recId, 'messages'));
  const pieces: PieceJointe[] = [];
  if (fichiers.length) {
    if (!storage) throw new Error('Firebase Storage non configuré');
    for (const [i, f] of fichiers.entries()) {
      const chemin = `reclamations/${recId}/${refMessage.id}/${nomStockage(f.name, i + 1)}`;
      await uploadBytes(ref(storage, chemin), f, { contentType: f.type });
      pieces.push({ nom: f.name.slice(0, 200), chemin, type: f.type, taille: f.size });
    }
  }
  const lot = writeBatch(base());
  lot.set(refMessage, {
    auteur_type: auteur.type,
    auteur_id: moi(),
    auteur_nom: auteur.nom,
    contenu: contenu.trim(),
    visibilite,
    evenement: null,
    cree_le: serverTimestamp(),
    ...(pieces.length ? { pieces } : {}),
  });
  await lot.commit();
}

/** Adresse temporaire d'une pièce jointe (accès contrôlé par storage.rules). */
export async function lienPiece(chemin: string): Promise<string> {
  if (!storage) throw new Error('Firebase Storage non configuré');
  return getDownloadURL(ref(storage, chemin));
}

/** Réponse de l'EMF à une réclamation escaladée : elle revient au support. */
export async function repondreCommeEmf(rec: Reclamation, reponse: string, auteurNom: string): Promise<void> {
  const uid = moi();
  const lot = writeBatch(base());
  const ref = doc(base(), 'reclamations', rec.id);
  lot.update(ref, { statut: 'EN_COURS', reponse_emf: reponse.trim(), updated_at: serverTimestamp(), updated_by: uid });
  lot.set(doc(collection(ref, 'messages')), {
    auteur_type: 'EMF',
    auteur_id: uid,
    auteur_nom: auteurNom,
    contenu: `Réponse de l’EMF : ${reponse.trim()}`,
    visibilite: 'EQUIPE',
    evenement: 'REPONSE_EMF',
    cree_le: serverTimestamp(),
  });
  await lot.commit();
}
