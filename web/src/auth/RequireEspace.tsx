import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useAuth } from './AuthProvider';
import { aUnRole, ESPACES, type Espace } from './roles';
import { EcranChargement } from '../components/EcranChargement';

/**
 * Protège un espace (/admin, /emf, /audit).
 * Garde côté interface uniquement : la vraie protection des données est assurée
 * par les règles Firestore et le serveur, qui relisent les mêmes claims.
 */
export function RequireEspace({ espace, children }: { espace: Espace; children: ReactNode }) {
  const { chargement, session, refus } = useAuth();
  const location = useLocation();

  if (chargement) return <EcranChargement />;
  if (refus) return <Navigate to="/acces-refuse" replace />;
  if (!session) return <Navigate to="/connexion" replace state={{ depuis: location.pathname }} />;
  if (!aUnRole(session.roles, ESPACES[espace].roles)) {
    return <Navigate to="/acces-refuse" replace />;
  }
  return <>{children}</>;
}
