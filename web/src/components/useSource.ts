import { useEffect, useState } from 'react';

/**
 * Charge une source indépendante : undefined pendant l'attente, null si elle est refusée ou en panne.
 * « charger » vaut null si le rôle n'a pas accès à la source (elle reste alors undefined). C'est sinon
 * une fonction stable (hors du composant ou useCallback). Si elle change, l'ancienne valeur reste affichée
 * jusqu'à l'arrivée de la nouvelle.
 */
export function useSource<T>(charger: ((jour: string) => Promise<T>) | null, jour: string): T | null | undefined {
  const [valeur, setValeur] = useState<T | null | undefined>(undefined);
  useEffect(() => {
    if (!charger) return;
    let actif = true;
    charger(jour)
      .then((v) => actif && setValeur(v))
      .catch(() => actif && setValeur(null));
    return () => {
      actif = false;
    };
  }, [charger, jour]);
  return valeur;
}
