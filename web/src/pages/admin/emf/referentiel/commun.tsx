import { useCallback, useEffect, useState } from 'react';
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

// Les briques d'édition sont partagées avec les autres modules.
// eslint-disable-next-line react-refresh/only-export-components
export { CarteEdition, PastilleActif, ouNull, ouVide, texteOuNull } from '../../../../components/Edition';
