import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  type User,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../firebase/config';
import { confirmerAccesPersonnel } from '../services/personnel';
import { estRole, ROLES_EMF, type Role } from './roles';

/** Fiche `personnel/{uid}` dans Firestore (lecture seule côté web). */
export interface FichePersonnel {
  nom: string;
  prenoms: string;
  email: string;
  fonction?: string;
  organisation: 'NTEMO' | 'EMF' | 'EXTERNE';
  statut: 'INVITE' | 'ACTIF' | 'DESACTIVE';
}

export interface Session {
  utilisateur: User;
  /** Rôles lus dans les custom claims du jeton : c'est la source qui fait foi pour les droits. */
  roles: Role[];
  emfId: string | null;
  fiche: FichePersonnel | null;
}

/** Pourquoi une personne connectée n'a pas accès au back-office. */
export type MotifRefus = 'AUCUN_ROLE' | 'COMPTE_DESACTIVE' | 'EMF_MANQUANT';

interface AuthContexte {
  chargement: boolean;
  session: Session | null;
  refus: MotifRefus | null;
  connexion: (email: string, motDePasse: string) => Promise<void>;
  deconnexion: () => Promise<void>;
  reinitialiserMotDePasse: (email: string) => Promise<void>;
}

const Contexte = createContext<AuthContexte | null>(null);

async function chargerSession(utilisateur: User): Promise<{ session: Session | null; refus: MotifRefus | null }> {
  // forceRefresh : les claims changent quand un administrateur modifie les rôles.
  const jeton = await utilisateur.getIdTokenResult(true);
  const bruts = jeton.claims.roles;
  const roles = Array.isArray(bruts) ? bruts.filter(estRole) : [];
  const emfId = typeof jeton.claims.emf_id === 'string' ? jeton.claims.emf_id : null;

  if (roles.length === 0) return { session: null, refus: 'AUCUN_ROLE' };
  if (roles.some((r) => ROLES_EMF.includes(r)) && !emfId) {
    return { session: null, refus: 'EMF_MANQUANT' };
  }

  let fiche: FichePersonnel | null = null;
  if (db) {
    const snap = await getDoc(doc(db, 'personnel', utilisateur.uid));
    fiche = snap.exists() ? (snap.data() as FichePersonnel) : null;
  }
  if (fiche?.statut === 'DESACTIVE') return { session: null, refus: 'COMPTE_DESACTIVE' };
  if (fiche?.statut === 'INVITE') {
    await confirmerAccesPersonnel()
      .then((r) => {
        if (fiche && r.statut === 'ACTIF') fiche = { ...fiche, statut: 'ACTIF' };
      })
      .catch(() => {});
  }

  return { session: { utilisateur, roles, emfId, fiche }, refus: null };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // Sans Firebase configuré, il n'y a rien à attendre.
  const [chargement, setChargement] = useState(auth !== null);
  const [session, setSession] = useState<Session | null>(null);
  const [refus, setRefus] = useState<MotifRefus | null>(null);

  useEffect(() => {
    if (!auth) return;
    return onAuthStateChanged(auth, async (utilisateur) => {
      setChargement(true);
      if (!utilisateur) {
        setSession(null);
        setRefus(null);
      } else {
        try {
          const resultat = await chargerSession(utilisateur);
          // L'utilisateur a pu changer (déconnexion) pendant le chargement : on ignore ce résultat.
          if (auth?.currentUser?.uid !== utilisateur.uid) return;
          setSession(resultat.session);
          setRefus(resultat.refus);
        } catch (e) {
          console.error('Chargement de la session impossible', e);
          setSession(null);
          setRefus('AUCUN_ROLE');
        }
      }
      setChargement(false);
    });
  }, []);

  const valeur: AuthContexte = {
    chargement,
    session,
    refus,
    connexion: async (email, motDePasse) => {
      if (!auth) throw new Error('Firebase non configuré');
      await signInWithEmailAndPassword(auth, email.trim(), motDePasse);
    },
    deconnexion: async () => {
      if (auth) await signOut(auth);
    },
    reinitialiserMotDePasse: async (email) => {
      if (!auth) throw new Error('Firebase non configuré');
      await sendPasswordResetEmail(auth, email.trim());
    },
  };

  return <Contexte.Provider value={valeur}>{children}</Contexte.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContexte {
  const ctx = useContext(Contexte);
  if (!ctx) throw new Error('useAuth doit être utilisé dans <AuthProvider>');
  return ctx;
}
