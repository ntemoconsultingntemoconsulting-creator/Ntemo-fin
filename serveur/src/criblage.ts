/**
 * Criblage des clients contre les listes de sanctions et de personnes politiquement exposées [KYC-06, LBC].
 * Module pur (sans Firebase) : le même fichier est recopié dans web/src/services/criblage.ts.
 *
 * Principe : comparer des noms écrits différemment (accents, ordre prénom/nom, particules, une faute
 * de frappe) sans noyer la conformité sous les homonymes.
 * - FORTE : tous les éléments du nom listé se retrouvent exactement chez le client (ordre indifférent),
 *   ou correspondance possible confirmée par la même date de naissance.
 * - POSSIBLE : tous les éléments se retrouvent, l'un d'eux à une lettre près (noms de 5 lettres ou plus).
 * - Une date de naissance connue des deux côtés et différente écarte la correspondance (homonyme).
 */

export type TypeListe = 'SANCTIONS' | 'PPE';
export type NiveauCorrespondance = 'FORTE' | 'POSSIBLE';

export interface EntreeListe {
  id: string;
  liste: TypeListe;
  nom_complet: string;
  alias: readonly string[];
  date_naissance: string | null;
  actif: boolean;
}

export interface PersonneCriblee {
  nom: string;
  prenoms: string;
  date_naissance: string | null;
}

export interface Correspondance {
  entree_id: string;
  liste: TypeListe;
  niveau: NiveauCorrespondance;
  /** Le nom (ou l'alias) de la liste qui correspond. */
  nom_liste: string;
}

const PARTICULES = new Set(['DE', 'DU', 'DES', 'LA', 'LE', 'EL', 'AL', 'BIN', 'BEN', 'VAN', 'VON', 'DA', 'DOS']);

/** « Jean-Marie N'Guessan de la Croix » → ['JEAN', 'MARIE', 'NGUESSAN', 'CROIX']. */
export function elementsDuNom(nom: string): string[] {
  return nom
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/['’`]/g, '')
    .replace(/[^A-Z]+/g, ' ')
    .split(' ')
    .filter((t) => t.length >= 2 && !PARTICULES.has(t));
}

/** Distance de Levenshtein bornée à 1 : les deux mots diffèrent-ils d'au plus une lettre ? */
export function aUneLettrePres(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let ecarts = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++ecarts > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return ecarts + (a.length - i) + (b.length - j) <= 1;
}

/** Niveau de correspondance entre les éléments d'un nom listé et ceux du client, ou null. */
function comparer(listes: string[], client: string[]): NiveauCorrespondance | null {
  if (listes.length === 0 || client.length === 0) return null;
  // Un nom listé d'un seul élément ne suffit pas à désigner quelqu'un, sauf si le client n'a lui aussi qu'un élément.
  if (listes.length === 1 && client.length > 1) return null;
  const restants = [...client];
  let approx = 0;
  for (const t of listes) {
    const exact = restants.indexOf(t);
    if (exact >= 0) {
      restants.splice(exact, 1);
      continue;
    }
    const proche = t.length >= 5 ? restants.findIndex((c) => c.length >= 5 && aUneLettrePres(t, c)) : -1;
    if (proche < 0) return null;
    restants.splice(proche, 1);
    approx++;
  }
  if (approx === 0) return 'FORTE';
  return approx === 1 ? 'POSSIBLE' : null;
}

/** Toutes les correspondances d'une personne avec les entrées actives des listes. */
export function cribler(personne: PersonneCriblee, entrees: readonly EntreeListe[]): Correspondance[] {
  const client = elementsDuNom(`${personne.prenoms} ${personne.nom}`);
  const resultats: Correspondance[] = [];
  for (const e of entrees) {
    if (!e.actif) continue;
    let meilleur: { niveau: NiveauCorrespondance; nom: string } | null = null;
    for (const nom of [e.nom_complet, ...e.alias]) {
      const n = comparer(elementsDuNom(nom), client);
      if (n && (!meilleur || (n === 'FORTE' && meilleur.niveau === 'POSSIBLE'))) meilleur = { niveau: n, nom };
      if (meilleur?.niveau === 'FORTE') break;
    }
    if (!meilleur) continue;
    if (e.date_naissance && personne.date_naissance) {
      if (e.date_naissance !== personne.date_naissance) continue; // homonyme écarté
      meilleur.niveau = 'FORTE';
    }
    resultats.push({ entree_id: e.id, liste: e.liste, niveau: meilleur.niveau, nom_liste: meilleur.nom });
  }
  // Les sanctions et les correspondances fortes d'abord.
  return resultats.sort((a, b) => Number(b.liste === 'SANCTIONS') - Number(a.liste === 'SANCTIONS') || Number(b.niveau === 'FORTE') - Number(a.niveau === 'FORTE'));
}
