import { collection, doc, getDocs, serverTimestamp, type Timestamp } from 'firebase/firestore';
import { db } from '../firebase/config';
import { ecrireAvecAudit } from './audit';
import type { ClientParraine } from './parrainage';

/** Ambassadeurs NTÊMO et parrainage [KYC-09, ADM-05]. */

export interface Ambassadeur {
  code: string;
  nom: string;
  prenoms: string;
  telephone: string;
  zone: string;
  statut: 'ACTIF' | 'SUSPENDU';
  /** Prime versée pour chaque client parrainé dont l'identité est vérifiée (FCFA). */
  prime_par_client: number;
  created_at: Timestamp | null;
}

function base() {
  if (!db) throw new Error('Firebase non configuré');
  return db;
}

export async function listerAmbassadeurs(): Promise<Ambassadeur[]> {
  const snap = await getDocs(collection(base(), 'ambassadeurs'));
  return snap.docs.map((d) => d.data() as Ambassadeur);
}

/** Les clients, réduits à ce qu'il faut pour les statistiques de parrainage. */
export async function clientsParraines(): Promise<ClientParraine[]> {
  const snap = await getDocs(collection(base(), 'utilisateurs'));
  return snap.docs.map((d) => {
    const x = d.data();
    const cree = x.created_at as Timestamp | undefined;
    return {
      code_parrainage: x.parrainage?.code ?? null,
      niveau_kyc: x.niveau_kyc ?? 0,
      statut: x.statut ?? 'EN_INSCRIPTION',
      inscrit_le: cree ? cree.toDate().toISOString().slice(0, 10) : null,
    };
  });
}

export async function enregistrerAmbassadeur(a: Omit<Ambassadeur, 'created_at'>, avant: Ambassadeur | null): Promise<void> {
  await ecrireAvecAudit({
    action: avant ? 'AMBASSADEUR_MODIFIE' : 'AMBASSADEUR_AJOUTE',
    objetType: 'AMBASSADEUR',
    objetId: a.code,
    avant: avant ? { ...avant, created_at: undefined } : undefined,
    apres: a,
    ecritures: [
      {
        ref: doc(base(), 'ambassadeurs', a.code),
        donnees: { ...a, created_at: avant ? avant.created_at : serverTimestamp() },
      },
    ],
  });
}
