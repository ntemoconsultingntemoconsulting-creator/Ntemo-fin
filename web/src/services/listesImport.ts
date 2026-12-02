/**
 * Import CSV des listes de sanctions et de PPE [KYC-06]. Sans dépendance : testé dans listesImport.test.ts.
 *
 * Colonnes (séparateur « ; » ou « , », première ligne d'en-têtes) :
 *   liste ; nom_complet ; alias ; date_naissance ; nationalite ; fonction ; source ; reference
 * - liste : SANCTIONS ou PPE ;
 * - alias : séparés par « | » ;
 * - date_naissance : AAAA-MM-JJ ou JJ/MM/AAAA, facultative.
 */
import { elementsDuNom, type TypeListe } from './criblage.ts';

export interface EntreeImportee {
  id: string;
  liste: TypeListe;
  nom_complet: string;
  alias: string[];
  date_naissance: string | null;
  nationalite: string | null;
  fonction: string | null;
  source: string;
  reference: string | null;
}

export const COLONNES_IMPORT = ['liste', 'nom_complet', 'alias', 'date_naissance', 'nationalite', 'fonction', 'source', 'reference'] as const;

/** Découpe une ligne CSV en tenant compte des guillemets (« "Dupont; Jean" »). */
export function decouperLigne(ligne: string, sep: string): string[] {
  const cellules: string[] = [];
  let courant = '';
  let entreGuillemets = false;
  for (let i = 0; i < ligne.length; i++) {
    const c = ligne[i];
    if (entreGuillemets) {
      if (c === '"' && ligne[i + 1] === '"') {
        courant += '"';
        i++;
      } else if (c === '"') entreGuillemets = false;
      else courant += c;
    } else if (c === '"') entreGuillemets = true;
    else if (c === sep) {
      cellules.push(courant.trim());
      courant = '';
    } else courant += c;
  }
  cellules.push(courant.trim());
  return cellules;
}

function date(v: string): string | null | undefined {
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : undefined;
}

/** Identifiant stable : réimporter la même personne met à jour son entrée au lieu d'en créer une autre. */
export function identifiantEntree(liste: TypeListe, nom: string, dateNaissance: string | null): string {
  return [liste.toLowerCase(), ...elementsDuNom(nom).map((t) => t.toLowerCase()), dateNaissance ?? ''].filter(Boolean).join('-').slice(0, 140);
}

export function lireCsvListes(texte: string): { entrees: EntreeImportee[]; erreurs: { ligne: number; message: string }[] } {
  const lignes = texte.replace(/^﻿/, '').split(/\r?\n/);
  const entete = lignes[0] ?? '';
  const sep = (entete.match(/;/g)?.length ?? 0) >= (entete.match(/,/g)?.length ?? 0) ? ';' : ',';
  const colonnes = decouperLigne(entete, sep).map((c) => c.toLowerCase());
  const manquantes = ['liste', 'nom_complet', 'source'].filter((c) => !colonnes.includes(c));
  if (manquantes.length) return { entrees: [], erreurs: [{ ligne: 1, message: `Colonnes obligatoires absentes : ${manquantes.join(', ')}.` }] };

  const entrees = new Map<string, EntreeImportee>();
  const erreurs: { ligne: number; message: string }[] = [];
  for (let i = 1; i < lignes.length; i++) {
    if (!lignes[i].trim()) continue;
    const cellules = decouperLigne(lignes[i], sep);
    const v = (c: string) => cellules[colonnes.indexOf(c)]?.trim() ?? '';
    const brute = v('liste').toUpperCase();
    const liste: TypeListe | null = brute.startsWith('SANCTION') ? 'SANCTIONS' : brute === 'PPE' ? 'PPE' : null;
    const nom = v('nom_complet');
    const naissance = date(v('date_naissance'));
    const source = v('source');
    if (!liste) erreurs.push({ ligne: i + 1, message: `liste « ${v('liste')} » inconnue (SANCTIONS ou PPE).` });
    else if (nom.length < 2 || elementsDuNom(nom).length === 0) erreurs.push({ ligne: i + 1, message: 'nom absent ou illisible.' });
    else if (naissance === undefined)
      erreurs.push({ ligne: i + 1, message: `date de naissance « ${v('date_naissance')} » illisible (AAAA-MM-JJ ou JJ/MM/AAAA).` });
    else if (source.length < 2) erreurs.push({ ligne: i + 1, message: 'source absente (ONU, UE, ANIF…).' });
    else {
      const id = identifiantEntree(liste, nom, naissance);
      const opt = (c: string, max: number) => v(c).slice(0, max) || null;
      entrees.set(id, {
        id,
        liste,
        nom_complet: nom.slice(0, 200),
        alias: v('alias')
          .split('|')
          .map((a) => a.trim().slice(0, 200))
          .filter((a) => a.length >= 2)
          .slice(0, 20),
        date_naissance: naissance,
        nationalite: opt('nationalite', 80),
        fonction: opt('fonction', 200),
        source: source.slice(0, 80),
        reference: opt('reference', 80),
      });
    }
  }
  return { entrees: [...entrees.values()], erreurs };
}
