import { Link } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { ESPACES, aUnRole, type Espace } from '../auth/roles';
import { MENUS } from '../layouts/navigation';

export function AccueilEspace({ espace }: { espace: Espace }) {
  const { session } = useAuth();
  if (!session) return null;

  const modules = MENUS[espace].filter(
    (e) => e.chemin !== '' && (!e.roles || aUnRole(session.roles, e.roles)),
  );
  const prenom = session.fiche?.prenoms ?? '';

  return (
    <section>
      <h1>Bonjour{prenom ? ` ${prenom}` : ''}</h1>
      <p className="sous-titre">{ESPACES[espace].libelle}</p>
      <div className="grille-modules">
        {modules.map((m) => (
          <Link key={m.chemin} to={`${ESPACES[espace].chemin}/${m.chemin}`} className="carte carte-module">
            <strong>{m.libelle}</strong>
            <span>Étape {m.etape}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
