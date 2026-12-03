import { useEffect, useState, useSyncExternalStore } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { ESPACES, ROLE_LIBELLES, aUnRole, espacesAccessibles, type Espace } from '../auth/roles';
import { Logo } from '../components/Logo';
import { NavIcon } from '../components/NavIcon';
import { UiIcon } from '../components/UiIcon';
import { ICONES_GROUPE, MENUS, type GroupeMenu } from './navigation';

type Theme = 'light' | 'dark';

function lireThemeInitial(): Theme {
  if (typeof window === 'undefined') return 'light';
  const sauvegarde = window.localStorage.getItem('ntemo-theme');
  if (sauvegarde === 'light' || sauvegarde === 'dark') return sauvegarde;
  return 'light';
}

function initiales(nom: string): string {
  const parts = nom.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  return nom.slice(0, 2).toUpperCase();
}

function lireSidebarReduite(): boolean {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem('ntemo-sidebar-reduite') === '1';
}

// Même seuil que la feuille de style : en dessous, le menu est un panneau qui s'ouvre par-dessus la page.
const ecranEtroit = window.matchMedia('(max-width: 860px)');
function suivreLargeur(rappel: () => void) {
  ecranEtroit.addEventListener('change', rappel);
  return () => ecranEtroit.removeEventListener('change', rappel);
}

export function EspaceLayout({ espace }: { espace: Espace }) {
  const { session, deconnexion } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [menuOuvert, setMenuOuvert] = useState(false);
  const [reductionChoisie, setSidebarReduite] = useState<boolean>(lireSidebarReduite);
  const etroit = useSyncExternalStore(suivreLargeur, () => ecranEtroit.matches);
  const sidebarReduite = reductionChoisie && !etroit;
  // Choix de la personne ; sans choix, seul le menu de la page ouverte est déroulé.
  const [menusDeroules, setMenusDeroules] = useState<Partial<Record<GroupeMenu, boolean>>>({});
  const [theme, setTheme] = useState<Theme>(lireThemeInitial);
  const [confirmDeconnexion, setConfirmDeconnexion] = useState(false);
  const [deconnexionEnCours, setDeconnexionEnCours] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem('ntemo-theme', theme);
  }, [theme]);

  useEffect(() => {
    window.localStorage.setItem('ntemo-sidebar-reduite', reductionChoisie ? '1' : '0');
  }, [reductionChoisie]);

  useEffect(() => {
    if (!confirmDeconnexion) return;
    const surEchap = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deconnexionEnCours) setConfirmDeconnexion(false);
    };
    window.addEventListener('keydown', surEchap);
    return () => window.removeEventListener('keydown', surEchap);
  }, [confirmDeconnexion, deconnexionEnCours]);

  async function confirmerEtDeconnecter() {
    setDeconnexionEnCours(true);
    try {
      await deconnexion();
      navigate('/connexion', { replace: true });
    } finally {
      setDeconnexionEnCours(false);
      setConfirmDeconnexion(false);
    }
  }

  // RequireEspace garantit la session ; ce garde-fou satisfait le typage.
  if (!session) return null;

  const base = ESPACES[espace].chemin;
  const entrees = MENUS[espace].filter((e) => !e.roles || aUnRole(session.roles, e.roles));
  const groupes = [...new Set(entrees.map((e) => e.groupe))];
  const pageActive = entrees.find((e) => e.chemin === (pathname.slice(base.length + 1).split('/')[0] ?? ''));
  const autresEspaces = espacesAccessibles(session.roles).filter((e) => e !== espace);
  const nomAffiche = session.fiche
    ? `${session.fiche.prenoms} ${session.fiche.nom}`
    : (session.utilisateur.email ?? 'Utilisateur');

  return (
    <div className={`shell ${menuOuvert ? 'menu-ouvert' : ''} ${sidebarReduite ? 'sidebar-reduite' : ''}`}>
      <aside className="sidebar" aria-label="Navigation principale">
        <div className="sidebar-entete">
          <div className="sidebar-entete-ligne">
            <Logo />
            <button
              type="button"
              className="btn-reduire-sidebar"
              aria-label={sidebarReduite ? 'Déplier le menu' : 'Réduire le menu'}
              title={sidebarReduite ? 'Déplier le menu' : 'Réduire le menu'}
              onClick={() => setSidebarReduite((v) => !v)}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {sidebarReduite ? <path d="M9 18l6-6-6-6" /> : <path d="M15 18l-6-6 6-6" />}
              </svg>
            </button>
          </div>
          <span className="sidebar-espace">{ESPACES[espace].libelle}</span>
        </div>
        <nav>
          {groupes.map((g, i) => {
            const contientPage = g !== undefined && pageActive?.groupe === g;
            // Menu réduit aux icônes : tout reste accessible, il n'y a pas la place d'un titre.
            const deroule = g === undefined || sidebarReduite || (menusDeroules[g] ?? contientPage);
            return (
            <div key={g ?? ''} className={`sidebar-groupe ${g ? 'sidebar-deroulant' : ''}`}>
              {g && (
                <button
                  type="button"
                  className={`sidebar-groupe-titre ${contientPage ? 'contient-page' : ''}`}
                  aria-expanded={deroule}
                  aria-controls={`menu-${i}`}
                  onClick={() => setMenusDeroules((m) => ({ ...m, [g]: !deroule }))}
                >
                  <UiIcon nom={ICONES_GROUPE[g]} taille={23} />
                  <span>{g}</span>
                  <svg className="chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </button>
              )}
              <ul id={`menu-${i}`} hidden={!deroule}>
                {entrees
                  .filter((e) => e.groupe === g)
                  .map((e) => (
                    <li key={e.chemin}>
                      <NavLink
                        to={e.chemin ? `${base}/${e.chemin}` : base}
                        end={e.chemin === ''}
                        title={sidebarReduite ? e.libelle : undefined}
                        onClick={() => setMenuOuvert(false)}
                      >
                        <NavIcon chemin={e.chemin} />
                        <span>{e.libelle}</span>
                      </NavLink>
                    </li>
                  ))}
              </ul>
            </div>
            );
          })}
        </nav>
        <div className="sidebar-pied">
          {autresEspaces.length > 0 && (
            <div className="sidebar-espaces">
              <span className="sidebar-espaces-titre">Autres espaces</span>
              {autresEspaces.map((e) => (
                <NavLink key={e} to={ESPACES[e].chemin} title={sidebarReduite ? ESPACES[e].libelle : undefined}>
                  <NavIcon chemin="emf" />
                  <span>{ESPACES[e].libelle}</span>
                </NavLink>
              ))}
            </div>
          )}
          <button
            type="button"
            className="btn-deconnexion-sidebar"
            title={sidebarReduite ? 'Se déconnecter' : undefined}
            onClick={() => setConfirmDeconnexion(true)}
          >
            <NavIcon chemin="deconnexion" />
            <span>Se déconnecter</span>
          </button>
        </div>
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
            <UiIcon nom="menu" taille={24} />
          </button>
          <span className="topbar-espace">
            {ESPACES[espace].libelle}
            {pageActive && (
              <>
                <span aria-hidden="true">/</span>
                <strong>{pageActive.libelle}</strong>
              </>
            )}
          </span>
          <div className="topbar-utilisateur">
            <button
              type="button"
              className="btn-theme"
              aria-label={theme === 'dark' ? 'Passer en mode clair' : 'Passer en mode sombre'}
              title={theme === 'dark' ? 'Mode clair' : 'Mode sombre'}
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            >
              <UiIcon nom={theme === 'dark' ? 'sun' : 'moon'} taille={22} />
            </button>
            <span className="avatar-utilisateur" aria-hidden="true">
              {initiales(nomAffiche)}
            </span>
            <div>
              <strong>{nomAffiche}</strong>
              <span>
                {session.roles.map((r) => ROLE_LIBELLES[r]).join(' · ')}
                {session.emfId ? ` · EMF ${session.emfId}` : ''}
              </span>
            </div>
            <button
              type="button"
              className="btn-theme"
              aria-label="Se déconnecter"
              title="Se déconnecter"
              onClick={() => setConfirmDeconnexion(true)}
            >
              <UiIcon nom="logout" taille={22} />
            </button>
          </div>
        </header>
        <main className="contenu">
          <Outlet />
        </main>
      </div>
      {menuOuvert && <div className="voile" onClick={() => setMenuOuvert(false)} aria-hidden="true" />}
      {confirmDeconnexion && (
        <div
          className="modale-voile"
          role="presentation"
          onClick={() => !deconnexionEnCours && setConfirmDeconnexion(false)}
        >
          <div
            className="modale carte"
            role="dialog"
            aria-modal="true"
            aria-labelledby="titre-confirm-deconnexion"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="titre-confirm-deconnexion">Confirmer la déconnexion</h2>
            <p className="doux">Voulez-vous vraiment vous déconnecter de votre session NTÊMO Fin ?</p>
            <div className="modale-actions">
              <button
                type="button"
                className="btn btn-secondaire"
                disabled={deconnexionEnCours}
                onClick={() => setConfirmDeconnexion(false)}
              >
                Annuler
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={deconnexionEnCours}
                onClick={confirmerEtDeconnecter}
              >
                {deconnexionEnCours ? 'Déconnexion…' : 'Se déconnecter'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
