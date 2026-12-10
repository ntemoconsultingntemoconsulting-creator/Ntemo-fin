import { useState, type FormEvent, type ReactNode } from 'react';

/** Cadre d'édition (ajout ou modification) avec boutons Annuler / Enregistrer (ou l'action précisée). */
export function CarteEdition({
  titre,
  children,
  onAnnuler,
  onValider,
  action = 'Enregistrer',
  actionEnCours = 'Enregistrement…',
}: {
  titre: string;
  children: ReactNode;
  onAnnuler: () => void;
  /** Renvoie false si la validation échoue (le cadre reste ouvert). */
  onValider: () => Promise<boolean>;
  /** Libellé du bouton principal, et pendant l'envoi. */
  action?: string;
  actionEnCours?: string;
}) {
  const [envoi, setEnvoi] = useState(false);

  async function soumettre(e: FormEvent) {
    e.preventDefault();
    setEnvoi(true);
    try {
      const ok = await onValider();
      if (ok) onAnnuler();
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <form className="carte-edition formulaire" onSubmit={soumettre} noValidate>
      <h3>{titre}</h3>
      <fieldset disabled={envoi}>{children}</fieldset>
      <div className="actions-formulaire">
        <button type="button" className="btn btn-secondaire" onClick={onAnnuler} disabled={envoi}>
          Annuler
        </button>
        <button type="submit" className="btn btn-primaire" disabled={envoi}>
          {envoi ? actionEnCours : action}
        </button>
      </div>
    </form>
  );
}

export function PastilleActif({ actif }: { actif: boolean }) {
  return <span className={`pastille ${actif ? 'pastille-ok' : 'pastille-off'}`}>{actif ? 'Actif' : 'Inactif'}</span>;
}

/** Convertit une saisie numérique facultative (NaN = vide) en nombre ou null. */
// eslint-disable-next-line react-refresh/only-export-components
export const ouNull = (v: number) => (Number.isNaN(v) ? null : v);
/** Inverse : null devient NaN (champ vide). */
// eslint-disable-next-line react-refresh/only-export-components
export const ouVide = (v: number | null) => (v === null ? NaN : v);
/** Texte facultatif : chaîne vide → null. */
// eslint-disable-next-line react-refresh/only-export-components
export const texteOuNull = (v: string | null) => (v && v.trim() ? v.trim() : null);
