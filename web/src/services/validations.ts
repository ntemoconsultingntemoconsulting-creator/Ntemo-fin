import { collection, doc, getDocs, query, serverTimestamp, Timestamp, where } from 'firebase/firestore';
import { auth, db } from '../firebase/config';
import { ecrireAvecAudit } from './audit';
import { DUREE_VALIDITE_HEURES, statutApresSignature, type StatutValidation, type TypeValidation } from './validationsRegles';

/**
 * Validations à deux personnes (étape 7) [EMF-11, SFD-05, RG-07]. Les retraits au-delà du seuil
 * sont créés par le serveur ; le portail crée les réapprovisionnements, signe et refuse.
 * Chaque décision est écrite avec son entrée de journal d'audit (rattachée à l'EMF).
 */

export const LIBELLES_TYPE_VALIDATION: Record<TypeValidation, string> = {
  RETRAIT_SEUIL: 'Retrait d’un client au-delà du seuil',
  RETRAIT_COLLECTE: 'Retrait d’une collecte',
  REAPPRO_MARCHAND: 'Réapprovisionnement d’un compte marchand',
};

export interface Validation {
  id: string;
  emf_id: string;
  type: TypeValidation;
  statut: StatutValidation;
  montant: number;
  objet: {
    client_nom?: string;
    client_uid?: string;
    numero_mobile_money?: string;
    operateur?: 'MTN' | 'AIRTEL';
    collecte_titre?: string;
    collecte_id?: string;
    beneficiaire?: string;
    validations_groupe?: string[];
    compte?: 'MTN' | 'AIRTEL';
    motif?: string;
  };
  demandeur: { type: 'CLIENT' | 'PERSONNEL' | 'SYSTEME'; uid: string; nom: string };
  signatures_requises: number;
  approbateurs: string[];
  signatures: Record<string, { nom: string; le: Timestamp | null }>;
  rejete_par?: string;
  rejete_nom?: string;
  motif_rejet?: string;
  rejete_le?: Timestamp | null;
  execution?: {
    statut: 'EXECUTE' | 'EN_ATTENTE_OPERATEUR' | 'ECHEC';
    operation_id?: string;
    message?: string;
    execute_le?: Timestamp | null;
  };
  created_at: Timestamp | null;
  expire_le: Timestamp;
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

export async function listerValidations(emfId: string): Promise<Validation[]> {
  const snap = await getDocs(query(collection(base(), 'validations'), where('emf_id', '==', emfId)));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<Validation, 'id'>), id: d.id }));
}

/** Signature (approbation) : une de plus ; la demande est approuvée quand le compte est atteint. */
export async function signer(v: Validation, monNom: string): Promise<void> {
  const uid = moi();
  const statut = statutApresSignature({ ...v, expire_le: v.expire_le.toDate() });
  await ecrireAvecAudit({
    action: statut === 'APPROUVEE' ? 'VALIDATION_APPROUVEE' : 'VALIDATION_SIGNEE',
    objetType: 'VALIDATION',
    objetId: v.id,
    emfId: v.emf_id,
    avant: { statut: v.statut, approbateurs: v.approbateurs },
    apres: { statut, approbateurs: [...v.approbateurs, uid], montant: v.montant, type: v.type },
    ecritures: [
      {
        ref: doc(base(), 'validations', v.id),
        fusion: true,
        donnees: { approbateurs: [...v.approbateurs, uid], signatures: { [uid]: { nom: monNom, le: serverTimestamp() } }, statut },
      },
    ],
  });
}

export async function refuser(v: Validation, motif: string, monNom: string): Promise<void> {
  const uid = moi();
  await ecrireAvecAudit({
    action: 'VALIDATION_REJETEE',
    objetType: 'VALIDATION',
    objetId: v.id,
    emfId: v.emf_id,
    avant: { statut: v.statut },
    apres: { statut: 'REJETEE', motif: motif.trim(), montant: v.montant, type: v.type },
    ecritures: [
      {
        ref: doc(base(), 'validations', v.id),
        fusion: true,
        donnees: { statut: 'REJETEE', rejete_par: uid, rejete_nom: monNom, motif_rejet: motif.trim(), rejete_le: serverTimestamp() },
      },
    ],
  });
}

/** Demande de réapprovisionnement d'un compte marchand : une autre personne de l'EMF devra la valider. */
export async function demanderReapprovisionnement(emfId: string, compte: 'MTN' | 'AIRTEL', montant: number, motif: string, monNom: string): Promise<void> {
  const uid = moi();
  const ref = doc(collection(base(), 'validations'));
  await ecrireAvecAudit({
    action: 'VALIDATION_DEMANDEE',
    objetType: 'VALIDATION',
    objetId: ref.id,
    emfId,
    apres: { type: 'REAPPRO_MARCHAND', compte, montant, motif: motif.trim() },
    ecritures: [
      {
        ref,
        donnees: {
          emf_id: emfId,
          type: 'REAPPRO_MARCHAND',
          statut: 'EN_ATTENTE',
          montant,
          objet: { compte, motif: motif.trim() },
          demandeur: { type: 'PERSONNEL', uid, nom: monNom },
          signatures_requises: 1,
          approbateurs: [],
          signatures: {},
          created_at: serverTimestamp(),
          // Un peu moins de 48 h : la règle refuse une échéance au-delà de 49 h après l'heure du serveur.
          expire_le: Timestamp.fromMillis(Date.now() + DUREE_VALIDITE_HEURES * 3_600_000 - 60_000),
        },
      },
    ],
  });
}
