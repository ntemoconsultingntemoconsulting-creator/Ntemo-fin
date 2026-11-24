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
