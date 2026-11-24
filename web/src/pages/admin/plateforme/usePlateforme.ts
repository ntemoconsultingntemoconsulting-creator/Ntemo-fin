import { useCallback, useEffect, useState } from 'react';
import { messageErreurEcriture } from '../../../services/emf';
import {
  enregistrerPlateforme,
  listerPlateforme,
  type CollectionPlateforme,
  type TypesPlateforme,
} from '../../../services/plateforme';
import type { AvecId } from '../../../services/referentielEmf';

export type Signaler = (type: 'ok' | 'erreur', texte: string) => void;

/** Message affiché en haut d'un module ; stable pour pouvoir servir dans les effets. */
export function useMessage() {
  const [message, setMessage] = useState<{ type: 'ok' | 'erreur'; texte: string } | null>(null);
  const signaler = useCallback<Signaler>((type, texte) => setMessage({ type, texte }), []);
  const effacer = useCallback(() => setMessage(null), []);
  return { message, signaler, effacer };
}

/** Charge une collection de la plateforme et expose l'enregistrement (avec journal), suivi d'un rechargement. */
export function useCollectionPlateforme<C extends CollectionPlateforme>(nom: C, signaler: Signaler) {
  const [elements, setElements] = useState<AvecId<TypesPlateforme[C]>[] | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let actif = true;
    listerPlateforme(nom)
      .then((e) => actif && setElements(e))
      .catch((e) => {
        console.error(e);
        if (actif) signaler('erreur', 'Impossible de charger ces données.');
      });
    return () => {
      actif = false;
    };
  }, [nom, version, signaler]);

  const recharger = useCallback(() => setVersion((v) => v + 1), []);

  const enregistrer = useCallback(
    async (id: string | null, donnees: TypesPlateforme[C], avant: TypesPlateforme[C] | null, succes: string) => {
      try {
        await enregistrerPlateforme(nom, id, donnees, avant);
        signaler('ok', succes);
        recharger();
        return true;
      } catch (e) {
        signaler('erreur', messageErreurEcriture(e));
        return false;
      }
    },
    [nom, signaler, recharger],
  );

  return { elements, enregistrer, recharger };
}
