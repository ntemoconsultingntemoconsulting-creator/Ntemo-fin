import { Navigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { espacesAccessibles, ESPACES } from '../auth/roles';
import { EcranChargement } from '../components/EcranChargement';

/** « / » : envoie chaque personne vers son espace principal. */
export function RedirectionAccueil() {
  const { chargement, session, refus } = useAuth();
  if (chargement) return <EcranChargement />;
  if (refus) return <Navigate to="/acces-refuse" replace />;
  if (!session) return <Navigate to="/connexion" replace />;
  const [premier] = espacesAccessibles(session.roles);
  return <Navigate to={premier ? ESPACES[premier].chemin : '/acces-refuse'} replace />;
}
