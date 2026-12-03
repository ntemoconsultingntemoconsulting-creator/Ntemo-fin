import type { InputHTMLAttributes, ReactNode } from 'react';
import { UiIcon, type NomUiIcon } from './UiIcon';

/**
 * Carte d'indicateur : icône ronde, titre court, valeur et précision.
 * La couleur suit la position dans la grille (index.css) ; « alerte » la passe en rouge.
 */
export function CarteIndicateur({
  titre,
  icone,
  valeur,
  meta,
  alerte = false,
  texte = false,
}: {
  titre: string;
  icone: NomUiIcon;
  valeur: ReactNode;
  meta: ReactNode;
  alerte?: boolean;
  /** Valeur en toutes lettres (date, mot) : taille réduite. */
  texte?: boolean;
}) {
  return (
    <div className={`carte indicateur ${alerte ? 'indicateur-alerte' : ''}`}>
      <span className="indicateur-icone">
        <UiIcon nom={icone} taille={26} />
      </span>
      <span className="indicateur-titre">{titre}</span>
      <strong className={texte ? 'indicateur-texte' : undefined}>{valeur}</strong>
      <span className="indicateur-meta">{meta}</span>
    </div>
  );
}

/** Champ de recherche avec icône loupe alignée à gauche. */
export function ChampRecherche(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return (
    <div className="champ-recherche">
      <UiIcon nom="search" taille={18} />
      <input type="search" aria-label="Rechercher" {...props} />
    </div>
  );
}
