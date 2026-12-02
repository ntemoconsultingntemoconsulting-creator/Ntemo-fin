import { collection, getDocs, type Timestamp } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { estRole, type Role } from '../auth/roles';
import { db, functions } from '../firebase/config';
import { messageErreurRegistre } from './registre';

export type OrganisationPersonnel = 'NTEMO' | 'EMF' | 'EXTERNE';
export type StatutPersonnel = 'INVITE' | 'ACTIF' | 'DESACTIVE';

export interface MembrePersonnel {
  uid: string;
  nom?: string;
  prenoms?: string;
  email: string;
  fonction?: string;
  organisation: OrganisationPersonnel;
  emf_id: string | null;
  roles: Role[];
  statut: StatutPersonnel;
  updated_at?: Timestamp;
}

function appeler<Req, Res>(nom: string, donnees: Req): Promise<Res> {
  if (!functions) throw new Error('Firebase non configuré');
  return httpsCallable<Req, Res>(functions, nom)(donnees).then((r) => r.data);
}

export async function listerPersonnel(): Promise<MembrePersonnel[]> {
  if (!db) throw new Error('Firebase non configuré');
  const snap = await getDocs(collection(db, 'personnel'));
  const liste = snap.docs.map((d) => {
    const data = d.data();
    return {
      uid: d.id,
      ...data,
      roles: Array.isArray(data.roles) ? data.roles.filter(estRole) : [],
    } as MembrePersonnel;
  });
  liste.sort((a, b) => `${a.nom ?? ''}${a.prenoms ?? ''}`.localeCompare(`${b.nom ?? ''}${b.prenoms ?? ''}`, 'fr'));
  return liste;
}

export function creerMembrePersonnel(donnees: {
  email: string;
  prenoms: string;
  nom: string;
  fonction: string | null;
  roles: Role[];
  emf_id: string | null;
}): Promise<{ uid: string; lienMotDePasse: string | null }> {
  return appeler('personnelCreer', donnees);
}

export function modifierMembrePersonnel(donnees: {
  uid: string;
  prenoms: string;
  nom: string;
  fonction: string | null;
  roles: Role[];
  emf_id: string | null;
}): Promise<{ ok: true }> {
  return appeler('personnelModifier', donnees);
}

export function desactiverMembrePersonnel(uid: string): Promise<{ statut: 'DESACTIVE' }> {
  return appeler('personnelDesactiver', { uid });
}

export function reactiverMembrePersonnel(donnees: {
  uid: string;
  roles: Role[];
  emf_id: string | null;
}): Promise<{ statut: 'ACTIF' }> {
  return appeler('personnelReactiver', donnees);
}

export function genererLienMotDePasse(uid: string): Promise<{ lienMotDePasse: string }> {
  return appeler('personnelLienMotDePasse', { uid });
}

export function confirmerAccesPersonnel(): Promise<{ statut: StatutPersonnel | null }> {
  return appeler('personnelConfirmerAcces', {});
}

export { messageErreurRegistre as messageErreurPersonnel };

