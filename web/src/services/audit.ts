import {
  collection,
  doc,
  serverTimestamp,
  writeBatch,
  type DocumentReference,
  type DocumentData,
} from 'firebase/firestore';
import { auth, db } from '../firebase/config';

export type TypeObjetAudit =
  | 'EMF'
  | 'EMF_PLAFONDS_KYC'
  | 'EMF_FRAIS'
  | 'EMF_AGENCE'
  | 'EMF_COMPTE_MARCHAND'
  | 'EMF_COMPTE_BANCAIRE'
  | 'EMF_CONVENTION'
  | 'OFFRE'
  | 'REGLE_COMMISSION'
  | 'PARAMETRES_PLATEFORME'
  | 'DOCUMENT_LEGAL'
  | 'FAQ'
  | 'ANNONCE'
  | 'CLIENT_KYC'
  | 'VALIDATION'
  | 'REGLES_LBC'
  | 'AMBASSADEUR'
  | 'LISTE_SURVEILLANCE';

export interface EcritureAuditee {
  ref: DocumentReference;
  donnees: DocumentData;
  /** true : ne modifie que les champs fournis (les autres sont conservés). */
  fusion?: boolean;
}

export interface OptionsAudit {
  action: string;
  objetType: TypeObjetAudit;
  /** Identifiant contrôlé par les règles (pour un EMF et ses sous-documents : le code de l'EMF). */
  objetId: string;
  avant?: unknown;
  apres?: unknown;
  ecritures: EcritureAuditee[];
  /** Pour le personnel d'un EMF : l'entrée de journal est rattachée à son EMF (vérifié par les règles). */
  emfId?: string;
}

/** Firestore refuse `undefined` et ne sait pas sérialiser certains objets : on garde une copie JSON propre. */
function copieJson(valeur: unknown): unknown {
  if (valeur === undefined) return null;
  return JSON.parse(JSON.stringify(valeur, (_cle, v: unknown) => (v === undefined ? null : v)));
}

/**
 * Écrit des documents ET leur entrée de journal d'audit dans un même lot atomique :
 * soit tout est enregistré, soit rien. Les règles Firestore refusent toute écriture
 * dont l'entrée de journal manque ou ne correspond pas (voir firestore.rules).
 *
 * Plus tard, cette fonction appellera une Cloud Function : les écrans n'auront pas à changer.
 */
export async function ecrireAvecAudit(options: OptionsAudit): Promise<void> {
  if (!db || !auth?.currentUser) throw new Error('Session expirée : reconnectez-vous.');
  const uid = auth.currentUser.uid;
  const lot = writeBatch(db);
  const entree = doc(collection(db, 'journal_audit'));

  lot.set(entree, {
    horodatage: serverTimestamp(),
    acteur_type: 'PERSONNEL',
    acteur_id: uid,
    action: options.action,
    objet_type: options.objetType,
    objet_id: options.objetId,
    valeur_avant: copieJson(options.avant),
    valeur_apres: copieJson(options.apres),
    ...(options.emfId ? { emf_id: options.emfId } : {}),
  });

  for (const e of options.ecritures) {
    lot.set(
      e.ref,
      {
        ...e.donnees,
        updated_at: serverTimestamp(),
        updated_by: uid,
        audit_id: entree.id,
      },
      { merge: e.fusion === true },
    );
  }

  await lot.commit();
}
