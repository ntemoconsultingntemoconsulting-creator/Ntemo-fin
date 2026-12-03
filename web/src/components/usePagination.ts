import { useState } from 'react';

export interface Page<T> {
  visibles: T[];
  page: number;
  pages: number;
  debut: number;
  fin: number;
  total: number;
  aller: (page: number) => void;
}

/** Découpe une liste déjà chargée. Si un filtre la raccourcit, la page est ramenée à la dernière qui existe. */
export function usePagination<T>(lignes: readonly T[], taille = 10): Page<T> {
  const [voulue, aller] = useState(1);
  const pages = Math.max(1, Math.ceil(lignes.length / taille));
  const page = Math.min(voulue, pages);
  const depart = (page - 1) * taille;
  const visibles = lignes.slice(depart, depart + taille);
  return { visibles, page, pages, debut: depart + 1, fin: depart + visibles.length, total: lignes.length, aller };
}
