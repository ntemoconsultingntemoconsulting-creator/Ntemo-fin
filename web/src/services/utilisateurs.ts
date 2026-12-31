import { collection, getDocs, type Timestamp } from 'firebase/firestore';
import { db } from '../firebase/config';
import { jourLocal } from '../components/filtresOutils';
import type { LigneUtilisateur } from './utilisateursFiltres';

/**
 * Comptes utilisateurs de l'application, pour l'administration NTÊMO (lecture seule : firestore.rules,
 * utilisateurs/{uid} lisible par le personnel NTÊMO). Chaque EMF voit les siens dans « Clients et KYC ».
 */
export async function listerUtilisateurs(): Promise<LigneUtilisateur[]> {
  if (!db) throw new Error('Firebase non configuré');
  const snap = await getDocs(collection(db, 'utilisateurs'));
  const jour = (t: unknown) => (t && typeof (t as Timestamp).toDate === 'function' ? jourLocal((t as Timestamp).toDate()) : null);
  return snap.docs.map((d) => {
    const x = d.data();
    return {
      uid: d.id,
      nom: typeof x.nom === 'string' ? x.nom : '',
      prenoms: typeof x.prenoms === 'string' ? x.prenoms : '',
      telephone: typeof x.telephone === 'string' ? x.telephone : '',
      email: typeof x.email === 'string' ? x.email : null,
      emf_id: typeof x.emf_id === 'string' && x.emf_id ? x.emf_id : null,
      niveau_kyc: Number(x.niveau_kyc ?? 1),
      statut: typeof x.statut === 'string' ? x.statut : 'EN_INSCRIPTION',
      fournisseur: x.fournisseur_connexion === 'GOOGLE' || x.fournisseur_connexion === 'TELEPHONE' ? x.fournisseur_connexion : null,
      telephone_confirme: x.telephone_confirme === true,
      compte_numero: typeof x.compte_epargne?.numero === 'string' ? x.compte_epargne.numero : null,
      ville: typeof x.ville === 'string' ? x.ville : null,
      parrainage: typeof x.parrainage?.code === 'string' ? x.parrainage.code : null,
      inscrit_le: jour(x.created_at),
      supprime_le: jour(x.suppression?.le),
    };
  });
}
