import { collection, doc, getDoc, getDocs, onSnapshot, orderBy, query, serverTimestamp, where, type Timestamp } from 'firebase/firestore';
import { getDownloadURL, ref } from 'firebase/storage';
import { auth, db, storage } from '../firebase/config';
import { ecrireAvecAudit, type EcritureAuditee } from './audit';
import type { VerificationKyc } from './kycControles';

export { lignesVerification, type EtatLigne, type VerificationKyc } from './kycControles';

/**
 * Clients et dossiers KYC (étape 4). Les clients et leurs dossiers sont créés par l'application
 * mobile ; le portail EMF les consulte et décide (KYC-05, EMF-02, EMF-03).
 */

export const STATUTS_CLIENT = ['EN_INSCRIPTION', 'ACTIF', 'BLOQUE', 'SUSPENDU', 'CLOTURE'] as const;
export type StatutClient = (typeof STATUTS_CLIENT)[number];
export const LIBELLES_STATUT_CLIENT: Record<StatutClient, string> = {
  EN_INSCRIPTION: 'En inscription',
  ACTIF: 'Actif',
  BLOQUE: 'Bloqué',
  SUSPENDU: 'Suspendu',
  CLOTURE: 'Clôturé',
};

export interface CompteEpargne {
  /** Numéro du compte dans le système comptable de l'EMF, qui fait foi. */
  numero: string;
  ouvert_le: Timestamp | null;
  ouvert_par: string;
}

export interface Client {
  uid: string;
  emf_id: string;
  telephone: string;
  email?: string | null;
  nom: string;
  prenoms: string;
  date_naissance?: string | null;
  sexe?: 'M' | 'F' | null;
  adresse?: string | null;
  ville?: string | null;
  quartier?: string | null;
  profession?: string | null;
  niveau_kyc: number;
  statut: StatutClient;
  compte_epargne: CompteEpargne | null;
  dernier_dossier_kyc?: string | null;
  created_at?: Timestamp | null;
}

export const TYPES_PIECE = { CNI: 'Carte nationale d’identité', PASSEPORT: 'Passeport', CARTE_CONSULAIRE: 'Carte consulaire', PERMIS: 'Permis de conduire', CARTE_REFUGIE: 'Carte de réfugié' } as const;
export type TypePiece = keyof typeof TYPES_PIECE;

export const TYPES_DOCUMENT_KYC = { PIECE_RECTO: 'Pièce : recto', PIECE_VERSO: 'Pièce : verso', SELFIE: 'Selfie de contrôle', JUSTIF_DOMICILE: 'Justificatif de domicile' } as const;
export type TypeDocumentKyc = keyof typeof TYPES_DOCUMENT_KYC;

export type StatutDossier = 'SOUMIS' | 'VALIDE' | 'REFUSE' | 'A_COMPLETER';
export const LIBELLES_STATUT_DOSSIER: Record<StatutDossier, string> = {
  SOUMIS: 'À traiter',
  VALIDE: 'Validé',
  REFUSE: 'Refusé',
  A_COMPLETER: 'À compléter',
};

export interface DossierKyc {
  id: string;
  utilisateur_id: string;
  emf_id: string;
  niveau_demande: 2 | 3;
  type_piece: TypePiece;
  numero_piece: string;
  date_delivrance?: string | null;
  date_expiration?: string | null;
  documents: { type: TypeDocumentKyc; chemin: string }[];
  statut: StatutDossier;
  motif: string | null;
  revu_par: string | null;
  revu_le: Timestamp | null;
  soumis_le: Timestamp | null;
}

/** Suit la vérification automatique d'un dossier (elle arrive quelques secondes après l'envoi). */
export function suivreVerification(dossierId: string, rappel: (v: VerificationKyc | null) => void, erreur: () => void): () => void {
  return onSnapshot(
    doc(base(), 'verifications_kyc', dossierId),
    (snap) => rappel(snap.exists() ? (snap.data() as VerificationKyc) : null),
    () => erreur(),
  );
}

export const MOTIFS_REFUS = [
  'Pièce illisible ou incomplète',
  'Pièce expirée',
  'Le selfie ne correspond pas à la photo de la pièce',
  'Les informations déclarées ne correspondent pas à la pièce',
  'Client mineur',
  'Suspicion de fraude ou de document falsifié',
] as const;

export const MOTIFS_COMPLEMENT = [
  'Merci de reprendre la photo du recto (floue ou coupée)',
  'Merci d’ajouter le verso de la pièce',
  'Merci de reprendre le selfie (visage non visible)',
  'Merci de corriger votre date de naissance ou votre nom',
] as const;

function base() {
  if (!db) throw new Error('Firebase non configuré');
  return db;
}

/** File d'attente : dossiers soumis de l'EMF, du plus ancien au plus récent (premier arrivé, premier servi). */
export async function dossiersATraiter(emfId: string): Promise<DossierKyc[]> {
  const q = query(collection(base(), 'dossiers_kyc'), where('emf_id', '==', emfId), where('statut', '==', 'SOUMIS'), orderBy('soumis_le', 'asc'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as Omit<DossierKyc, 'id'>), id: d.id }));
}

export async function dossiersDuClient(emfId: string, uid: string): Promise<DossierKyc[]> {
  const q = query(collection(base(), 'dossiers_kyc'), where('emf_id', '==', emfId), where('utilisateur_id', '==', uid), orderBy('soumis_le', 'desc'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as Omit<DossierKyc, 'id'>), id: d.id }));
}

export async function lireDossier(id: string): Promise<DossierKyc | null> {
  const snap = await getDoc(doc(base(), 'dossiers_kyc', id));
  return snap.exists() ? { ...(snap.data() as Omit<DossierKyc, 'id'>), id: snap.id } : null;
}

export async function clientsDeLEmf(emfId: string): Promise<Client[]> {
  const snap = await getDocs(query(collection(base(), 'utilisateurs'), where('emf_id', '==', emfId), orderBy('nom')));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<Client, 'uid'>), uid: d.id }));
}

export async function lireClient(uid: string): Promise<Client | null> {
  const snap = await getDoc(doc(base(), 'utilisateurs', uid));
  return snap.exists() ? { ...(snap.data() as Omit<Client, 'uid'>), uid: snap.id } : null;
}

/** Adresse temporaire d'un document du dossier (contrôlée par storage.rules). */
export function urlDocument(chemin: string): Promise<string> {
  if (!storage) throw new Error('Firebase Storage non configuré');
  return getDownloadURL(ref(storage, chemin));
}

export type Decision =
  | { type: 'VALIDE'; numeroCompte: string | null; telephoneConfirme: true }
  | { type: 'REFUSE'; motif: string }
  | { type: 'A_COMPLETER'; motif: string };

/**
 * Enregistre la décision de l'EMF sur un dossier, en un seul lot avec le journal d'audit :
 * - validation : le dossier passe à VALIDE, le client prend le niveau demandé et devient actif ;
 *   l'agent a confirmé avec le client que le numéro de téléphone est bien le sien ;
 *   à la première validation, le numéro du compte d'épargne ouvert chez l'EMF est enregistré (KYC-07) ;
 * - refus ou demande de complément : le motif est obligatoire et sera montré au client.
 * Les règles Firestore refusent toute hausse de niveau qui ne s'appuie pas sur ce dossier validé.
 */
export async function deciderDossier(dossier: DossierKyc, client: Client, decision: Decision): Promise<void> {
  const uid = auth?.currentUser?.uid;
  if (!uid) throw new Error('Session expirée : reconnectez-vous.');
  const refDossier = doc(base(), 'dossiers_kyc', dossier.id);
  const ecritures: EcritureAuditee[] = [
    {
      ref: refDossier,
      fusion: true,
      donnees: {
        statut: decision.type,
        motif: decision.type === 'VALIDE' ? null : decision.motif.trim(),
        ...(decision.type === 'VALIDE' ? { telephone_confirme: decision.telephoneConfirme } : {}),
        revu_par: uid,
        revu_le: serverTimestamp(),
      },
    },
  ];
  let apres: Record<string, unknown> = { dossier: dossier.id, decision: decision.type };

  if (decision.type === 'VALIDE') {
    const ouvrirCompte = !client.compte_epargne;
    if (ouvrirCompte && !decision.numeroCompte?.trim()) throw new Error('Le numéro du compte d’épargne est obligatoire.');
    const majClient: Record<string, unknown> = {
      niveau_kyc: Math.max(client.niveau_kyc, dossier.niveau_demande),
      dernier_dossier_kyc: dossier.id,
      statut: 'ACTIF',
      // Numéro confirmé par l'agent avec le client (plus de vérification par SMS à l'inscription).
      telephone_confirme: true,
    };
    if (ouvrirCompte) {
      majClient.compte_epargne = { numero: decision.numeroCompte!.trim(), ouvert_le: serverTimestamp(), ouvert_par: uid };
    }
    ecritures.push({ ref: doc(base(), 'utilisateurs', client.uid), fusion: true, donnees: majClient });
    apres = { ...apres, niveau_kyc: majClient.niveau_kyc, ...(ouvrirCompte ? { compte_ouvert: decision.numeroCompte!.trim() } : {}) };
  } else {
    apres = { ...apres, motif: decision.motif.trim() };
  }

  await ecrireAvecAudit({
    action: decision.type === 'VALIDE' ? 'KYC_VALIDE' : decision.type === 'REFUSE' ? 'KYC_REFUSE' : 'KYC_A_COMPLETER',
    objetType: 'CLIENT_KYC',
    objetId: client.uid,
    emfId: dossier.emf_id,
    avant: { niveau_kyc: client.niveau_kyc, statut_dossier: dossier.statut },
    apres,
    ecritures,
  });
}
