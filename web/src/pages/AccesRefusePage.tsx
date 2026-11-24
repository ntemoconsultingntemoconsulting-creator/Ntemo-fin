import { Link, useNavigate } from 'react-router';
import { useAuth, type MotifRefus } from '../auth/AuthProvider';
import { espacesAccessibles, ESPACES } from '../auth/roles';
import { Logo } from '../components/Logo';

const MESSAGES: Record<MotifRefus, string> = {
  AUCUN_ROLE:
    "Votre compte existe mais aucun rôle ne vous a été attribué. Contactez l'administrateur NTÊMO.",
  COMPTE_DESACTIVE: "Votre compte a été désactivé. Contactez l'administrateur NTÊMO.",
  EMF_MANQUANT:
    "Votre rôle concerne un EMF, mais aucun EMF n'est rattaché à votre compte. Contactez l'administrateur NTÊMO.",
};

export function AccesRefusePage() {
  const { session, refus, deconnexion } = useAuth();
  const navigate = useNavigate();
  const espaces = session ? espacesAccessibles(session.roles) : [];

  return (
    <div className="page-connexion">
      <div className="carte carte-connexion">
        <Logo taille="grand" />
        <h1>Accès refusé</h1>
        <p>{refus ? MESSAGES[refus] : "Vous n'avez pas les droits nécessaires pour cette page."}</p>
        {espaces.map((e) => (
          <Link key={e} to={ESPACES[e].chemin} className="btn btn-primaire">
            Aller à : {ESPACES[e].libelle}
          </Link>
        ))}
        {(session || refus) && (
          <button
            type="button"
            className="btn btn-secondaire"
            onClick={async () => {
              await deconnexion();
              navigate('/connexion', { replace: true });
            }}
          >
            Se déconnecter
          </button>
        )}
      </div>
    </div>
  );
}
