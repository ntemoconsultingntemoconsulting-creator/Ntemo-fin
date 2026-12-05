// Validation de la fiche d'un EMF, sans dépendance à Firebase (testable avec node --test).
import type { FicheEmf } from './emf';

export const MOTIF_CODE_EMF = /^[a-z0-9][a-z0-9-]{1,30}$/;

/** Propose un code à partir du sigle : « MUCODEC Bacongo » → « mucodec-bacongo ». */
export function proposerCode(sigle: string): string {
  return sigle
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 31);
}

/** Longueurs maximales des champs de la fiche, identiques à firestore.rules. */
export const LONGUEURS_MAX_FICHE = {
  raison_sociale: 200,
  sigle: 30,
  numero_agrement_cobac: 60,
  ville: 80,
  adresse: 300,
  telephone: 30,
  email: 120,
} as const;

export function validerFiche(f: FicheEmf): Partial<Record<keyof FicheEmf, string>> {
  const e: Partial<Record<keyof FicheEmf, string>> = {};
  if (!MOTIF_CODE_EMF.test(f.code)) {
    e.code = '2 à 31 caractères : lettres minuscules, chiffres et tirets (ex. mucodec-bacongo).';
  }
  if (f.raison_sociale.trim().length < 2) e.raison_sociale = 'Obligatoire.';
  if (!f.sigle.trim()) e.sigle = 'Obligatoire.';
  if (!f.numero_agrement_cobac.trim()) e.numero_agrement_cobac = 'Obligatoire : un EMF partenaire doit être agréé par la COBAC.';
  if (!f.ville.trim()) e.ville = 'Obligatoire.';
  if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) e.email = 'Adresse e-mail invalide.';
  // Longueurs maximales : les mêmes que firestore.rules (emfValide). Sans ce contrôle, un texte
  // trop long est refusé par les règles avec un message vague.
  for (const [cle, max] of Object.entries(LONGUEURS_MAX_FICHE) as [keyof typeof LONGUEURS_MAX_FICHE, number][]) {
    const v = f[cle];
    if (typeof v === 'string' && v.length > max && !e[cle]) e[cle] = `${max} caractères au maximum (actuellement ${v.length}).`;
  }
  return e;
}
