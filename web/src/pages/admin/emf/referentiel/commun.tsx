import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  enregistrerSousCollection,
  listerSousCollection,
  type AvecId,
  type SousCollection,
  type TypesSousCollection,
} from '../../../../services/referentielEmf';
import { messageErreurEcriture } from '../../../../services/emf';

/** Ce que l'écran détail transmet à chaque onglet du référentiel. */
export interface PropsOnglet {
  code: string;
  peutModifier: boolean;
  onMessage: (type: 'ok' | 'erreur', texte: string) => void;
}

/** Charge une sous-collection de l'EMF et expose une fonction d'enregistrement qui recharge ensuite. */
// eslint-disable-next-line react-refresh/only-export-components
export function useSousCollection<C extends SousCollection>(code: string, nom: C, onMessage: PropsOnglet['onMessage']) {
  const [elements, setElements] = useState<AvecId<TypesSousCollection[C]>[] | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let actif = true;
    listerSousCollection(code, nom)
      .then((e) => actif && setElements(e))
      .catch((e) => {
        console.error(e);
        if (actif) onMessage('erreur', 'Impossible de charger ces données.');
      });
    return () => {
      actif = false;
    };
  }, [code, nom, version, onMessage]);

  const enregistrer = useCallback(
    async (id: string | null, donnees: TypesSousCollection[C], avant: TypesSousCollection[C] | null, succes: string) => {
      try {
        await enregistrerSousCollection(code, nom, id, donnees, avant);
        onMessage('ok', succes);
        setVersion((v) => v + 1);
        return true;
      } catch (e) {
        onMessage('erreur', messageErreurEcriture(e));
        return false;
      }
    },
    [code, nom, onMessage],
  );

  return { elements, enregistrer };
}

/** Cadre d'édition (ajout ou modification) avec boutons Annuler / Enregistrer. */
export function CarteEdition({
  titre,
  children,
  onAnnuler,
  onValider,
}: {
  titre: string;
  children: ReactNode;
  onAnnuler: () => void;
  /** Renvoie false si la validation échoue (le cadre reste ouvert). */
  onValider: () => Promise<boolean>;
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
          {envoi ? 'Enregistrement…' : 'Enregistrer'}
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
