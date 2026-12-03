import type { ChangeEvent, ReactNode } from 'react';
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

/** Champ date : un clic n'importe où ouvre le calendrier du navigateur. */
function ChampCalendrier({ libelle, ...champ }: { libelle: string; value: string; min?: string; max?: string; onChange: (e: ChangeEvent<HTMLInputElement>) => void }) {
  return (
    <label className={`filtre-date filtre-calendrier ${champ.value ? 'filtre-actif' : ''}`}>
      <UiIcon nom="calendar" taille={18} />
      {libelle}
      <input
        type="date"
        {...champ}
        onClick={(e) => {
          try {
            e.currentTarget.showPicker();
          } catch {
            // Navigateur sans ouverture programmée : la saisie et l'icône du champ restent utilisables.
          }
        }}
      />
    </label>
  );
}

/** Période du … au … (AAAA-MM-JJ, vide = sans limite). */
export function PeriodeFiltre({ du, au, max, onDu, onAu }: { du: string; au: string; max?: string; onDu: (v: string) => void; onAu: (v: string) => void }) {
  return (
    <>
      <ChampCalendrier libelle="Du" value={du} max={au || max} onChange={(e) => onDu(e.target.value)} />
      <ChampCalendrier libelle="au" value={au} min={du || undefined} max={max} onChange={(e) => onAu(e.target.value)} />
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
