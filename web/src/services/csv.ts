/**
 * Fichiers CSV pour les rapports (ouverts surtout dans Excel en français) :
 * - séparateur « ; » et marque BOM UTF-8, pour qu'Excel affiche correctement les accents ;
 * - guillemets autour des valeurs qui contiennent un séparateur, un guillemet ou un retour à la ligne ;
 * - neutralisation des formules : une cellule qui commence par = + - @ (ou tabulation, retour chariot)
 *   serait exécutée par le tableur. On la préfixe d'une apostrophe (recommandation OWASP).
 */
export type Cellule = string | number | boolean | null | undefined;

const DEBUT_FORMULE = /^[=+\-@\t\r]/;

export function cellule(v: Cellule): string {
  if (v === null || v === undefined) return '';
  // Un nombre n'est jamais une formule : -1500 reste un nombre négatif.
  let t = String(v);
  if (typeof v !== 'number' && DEBUT_FORMULE.test(t)) t = `'${t}`;
  return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

export function versCsv(entetes: readonly string[], lignes: readonly (readonly Cellule[])[]): string {
  return '﻿' + [entetes, ...lignes].map((l) => l.map(cellule).join(';')).join('\r\n') + '\r\n';
}

/** Nom de fichier sûr : « journal-audit_2026-11-01_2026-11-30.csv ». */
export function nomFichier(rapport: string, debut: string, fin: string): string {
  return `${rapport}_${debut}_${fin}.csv`;
}
