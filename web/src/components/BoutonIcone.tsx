import type { ButtonHTMLAttributes } from 'react';
import { UiIcon, type NomUiIcon } from './UiIcon';

/** Action d'une ligne de tableau : icône ronde, libellé au survol et pour les lecteurs d'écran. */
export function BoutonIcone({
  icone,
  libelle,
  ton,
  ...props
}: { icone: NomUiIcon; libelle: string; ton?: 'danger' | 'succes' } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'className' | 'title'>) {
  return (
    <button type="button" className={`btn-icone ${ton ? `btn-icone-${ton}` : ''}`} title={libelle} {...props}>
      <UiIcon nom={icone} taille={18} />
      <span className="sr-only">{libelle}</span>
    </button>
  );
}
