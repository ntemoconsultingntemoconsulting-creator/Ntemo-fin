import { useId, type InputHTMLAttributes, type ReactNode } from 'react';

interface ChampProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  libelle: string;
  valeur: string;
  onChange: (valeur: string) => void;
  erreur?: string;
  aide?: ReactNode;
}

/** Champ de formulaire avec libellé, aide et message d'erreur reliés pour l'accessibilité. */
export function Champ({ libelle, valeur, onChange, erreur, aide, ...props }: ChampProps) {
  const id = useId();
  return (
    <div className={`champ ${erreur ? 'champ-erreur' : ''}`}>
      <label htmlFor={id}>
        {libelle}
        {props.required && <span aria-hidden="true"> *</span>}
      </label>
      <input
        id={id}
        value={valeur}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={erreur ? true : undefined}
        aria-describedby={erreur || aide ? `${id}-info` : undefined}
        {...props}
      />
      {(erreur || aide) && (
        <span id={`${id}-info`} className={erreur ? 'champ-message erreur' : 'champ-message'}>
          {erreur ?? aide}
        </span>
      )}
    </div>
  );
}

interface ChampEntierProps {
  libelle: string;
  valeur: number;
  onChange: (valeur: number) => void;
  erreur?: string;
  aide?: ReactNode;
  suffixe?: string;
  max?: number;
  decimales?: boolean;
  disabled?: boolean;
}

/** Saisie d'un nombre (montant en FCFA, jours, pourcentage). Un champ vide vaut NaN, donc invalide. */
export function ChampNombre({ libelle, valeur, onChange, erreur, aide, suffixe, max, decimales, disabled }: ChampEntierProps) {
  return (
    <Champ
      libelle={libelle}
      type="number"
      inputMode={decimales ? 'decimal' : 'numeric'}
      min={0}
      max={max}
      step={decimales ? 'any' : 1}
      valeur={Number.isNaN(valeur) ? '' : String(valeur)}
      onChange={(v) => onChange(v === '' ? NaN : Number(v))}
      erreur={erreur}
      aide={aide ?? suffixe}
      disabled={disabled}
    />
  );
}

interface ChampSelectProps<V extends string> {
  libelle: string;
  valeur: V;
  options: readonly V[];
  libelles: Record<V, string>;
  onChange: (valeur: V) => void;
  aide?: ReactNode;
  disabled?: boolean;
}

export function ChampSelect<V extends string>({ libelle, valeur, options, libelles, onChange, aide, disabled }: ChampSelectProps<V>) {
  const id = useId();
  return (
    <div className="champ">
      <label htmlFor={id}>{libelle}</label>
      <select id={id} value={valeur} onChange={(e) => onChange(e.target.value as V)} disabled={disabled} aria-describedby={aide ? `${id}-info` : undefined}>
        {options.map((o) => (
          <option key={o} value={o}>
            {libelles[o]}
          </option>
        ))}
      </select>
      {aide && (
        <span id={`${id}-info`} className="champ-message">
          {aide}
        </span>
      )}
    </div>
  );
}

export function ChampCase({ libelle, coche, onChange, aide }: { libelle: string; coche: boolean; onChange: (v: boolean) => void; aide?: ReactNode }) {
  return (
    <div className="champ champ-case">
      <label className="case">
        <input type="checkbox" checked={coche} onChange={(e) => onChange(e.target.checked)} />
        {libelle}
      </label>
      {aide && <span className="champ-message">{aide}</span>}
    </div>
  );
}
