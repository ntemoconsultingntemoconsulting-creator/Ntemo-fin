import type { ReactNode } from 'react';
import { UiIcon, type NomUiIcon } from './UiIcon';

/** Liste ou section sans donnée : ce qui manque, pourquoi, et l'action possible. */
export function EtatVide({ icone, titre, children, action }: { icone: NomUiIcon; titre: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="etat-vide">
      <span className="etat-vide-icone">
        <UiIcon nom={icone} taille={30} />
      </span>
      <strong>{titre}</strong>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

/** Attente d'une page, d'un onglet ou d'un tableau. */
export function Chargement() {
  return (
    <p className="chargement" role="status">
      <span className="spinner" aria-hidden="true" />
      Chargement…
    </p>
  );
}
