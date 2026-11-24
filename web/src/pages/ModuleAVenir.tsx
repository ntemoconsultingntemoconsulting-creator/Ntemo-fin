import { useLocation } from 'react-router';
import { MENUS } from '../layouts/navigation';
import { ESPACES, type Espace } from '../auth/roles';

/** Page d'attente pour les modules pas encore construits : indique l'étape du plan. */
export function ModuleAVenir({ espace }: { espace: Espace }) {
  const { pathname } = useLocation();
  const relatif = pathname.slice(ESPACES[espace].chemin.length).replace(/^\//, '');
  const entree = MENUS[espace].find((e) => e.chemin === relatif);

  return (
    <section>
      <h1>{entree?.libelle ?? 'Module'}</h1>
      <div className="carte carte-info">
        <p>
          Ce module sera construit à l'<strong>étape {entree?.etape ?? '?'}</strong> du plan
          (<code>docs/analyse-modele-donnees.md</code>, § 10).
        </p>
      </div>
    </section>
  );
}
