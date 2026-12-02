import type { InputHTMLAttributes, ReactNode } from 'react';
import { UiIcon, type NomUiIcon } from './UiIcon';

/** Carte KPI harmonisée (titre court, icône, valeur principale et sous-libellé). */
export function CarteIndicateur({
  titre,
  icone,
  valeur,
  meta,
  principal = false,
  alerte = false,
  iconeVerte = false,
}: {
  titre: string;
  icone: NomUiIcon;
  valeur: ReactNode;
  meta: ReactNode;
  principal?: boolean;
  alerte?: boolean;
  iconeVerte?: boolean;
}) {
  const classe = ['carte indicateur', principal ? 'indicateur-principal' : '', alerte ? 'indicateur-alerte' : ''].filter(Boolean).join(' ');
  const classeIcone = ['indicateur-icone', !principal && !alerte && iconeVerte ? 'indicateur-icone-vert' : ''].filter(Boolean).join(' ');

  return (
    <div className={classe}>
      <div className="indicateur-entete">
        <span className="indicateur-titre">{titre}</span>
        <span className={classeIcone}>
          <UiIcon nom={icone} taille={18} />
        </span>
      </div>
      <strong>{valeur}</strong>
      <span className="indicateur-meta">{meta}</span>
    </div>
  );
}

/** Champ de recherche avec icône loupe alignée à gauche. */
export function ChampRecherche(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return (
    <div className="champ-recherche">
      <UiIcon nom="search" taille={16} />
      <input type="search" aria-label="Rechercher" {...props} />
    </div>
  );
}

