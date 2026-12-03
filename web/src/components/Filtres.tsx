import type { ReactNode } from 'react';
import { ChampRecherche } from './CarteIndicateur';
import { UiIcon } from './UiIcon';

export interface OptionFiltre {
  valeur: string;
  libelle: string;
}



/** Liste déroulante de filtre ; la valeur vide veut dire « tout ». */
export function SelectFiltre({
  libelle,
  tous,
  options,
  valeur,
  onChange,
}: {
  libelle: string;
  tous: string;
  options: readonly OptionFiltre[];
  valeur: string;
  onChange: (valeur: string) => void;
}) {
  return (
    <select aria-label={libelle} className={valeur ? 'filtre-actif' : ''} value={valeur} onChange={(e) => onChange(e.target.value)}>
      <option value="">{tous}</option>
      {options.map((o) => (
        <option key={o.valeur} value={o.valeur}>
          {o.libelle}
        </option>
      ))}
    </select>
  );
}

/** Période du … au … (AAAA-MM-JJ, vide = sans limite). */
export function PeriodeFiltre({ du, au, onDu, onAu }: { du: string; au: string; onDu: (v: string) => void; onAu: (v: string) => void }) {
  return (
    <>
      <label className="filtre-date">
        Du
        <input type="date" value={du} max={au || undefined} onChange={(e) => onDu(e.target.value)} />
      </label>
      <label className="filtre-date">
        au
        <input type="date" value={au} min={du || undefined} onChange={(e) => onAu(e.target.value)} />
      </label>
    </>
  );
}

/** Barre de filtres d'une liste : recherche, filtres de la page, puis « Réinitialiser » dès qu'un filtre est actif. */
export function BarreFiltres({
  recherche,
  onRecherche,
  indice,
  actif,
  onReinitialiser,
  children,
}: {
  recherche?: string;
  onRecherche?: (v: string) => void;
  indice?: string;
  actif: boolean;
  onReinitialiser: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="barre-filtres">
      {onRecherche && <ChampRecherche placeholder={indice} value={recherche} onChange={(e) => onRecherche(e.target.value)} />}
      {children}
      {actif && (
        <button type="button" className="btn btn-secondaire" onClick={onReinitialiser}>
          <UiIcon nom="x" taille={15} />
          <span>Réinitialiser</span>
        </button>
      )}
    </div>
  );
}
