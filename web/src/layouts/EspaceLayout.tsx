import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { ESPACES, ROLE_LIBELLES, aUnRole, espacesAccessibles, type Espace } from '../auth/roles';
import { Logo } from '../components/Logo';
import { MENUS } from './navigation';

export function EspaceLayout({ espace }: { espace: Espace }) {
  const { session, deconnexion } = useAuth();
  const navigate = useNavigate();
  const [menuOuvert, setMenuOuvert] = useState(false);

  // RequireEspace garantit la session ; ce garde-fou satisfait le typage.
  if (!session) return null;

  const base = ESPACES[espace].chemin;
  const entrees = MENUS[espace].filter((e) => !e.roles || aUnRole(session.roles, e.roles));
  const autresEspaces = espacesAccessibles(session.roles).filter((e) => e !== espace);
  const nomAffiche = session.fiche
    ? `${session.fiche.prenoms} ${session.fiche.nom}`
    : (session.utilisateur.email ?? 'Utilisateur');

  return (
    <div className={`shell ${menuOuvert ? 'menu-ouvert' : ''}`}>
      <aside className="sidebar" aria-label="Navigation principale">
        <div className="sidebar-entete">
          <Logo />
          <span className="sidebar-espace">{ESPACES[espace].libelle}</span>
        </div>
        <nav>
          <ul>
            {entrees.map((e) => (
              <li key={e.chemin}>
                <NavLink
                  to={e.chemin ? `${base}/${e.chemin}` : base}
                  end={e.chemin === ''}
                  onClick={() => setMenuOuvert(false)}
                >
                  {e.libelle}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        {autresEspaces.length > 0 && (
          <div className="sidebar-espaces">
            <span>Autres espaces</span>
            {autresEspaces.map((e) => (
              <NavLink key={e} to={ESPACES[e].chemin}>
                {ESPACES[e].libelle}
              </NavLink>
            ))}
          </div>
        )}
      </aside>

      <div className="principal">
        <header className="topbar">
          <button
            type="button"
            className="btn-menu"
            aria-label="Ouvrir le menu"
            aria-expanded={menuOuvert}
            onClick={() => setMenuOuvert((v) => !v)}
          >
            ☰
          </button>
          <div className="topbar-utilisateur">
            <div>
              <strong>{nomAffiche}</strong>
              <span>
                {session.roles.map((r) => ROLE_LIBELLES[r]).join(' · ')}
                {session.emfId ? ` · EMF ${session.emfId}` : ''}
              </span>
            </div>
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
          </div>
        </header>
        <main className="contenu">
          <Outlet />
        </main>
      </div>
      {menuOuvert && <div className="voile" onClick={() => setMenuOuvert(false)} aria-hidden="true" />}
    </div>
  );
}
