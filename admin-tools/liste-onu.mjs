#!/usr/bin/env node
/**
 * Convertit la liste consolidée du Conseil de sécurité de l'ONU (XML officiel) en fichier CSV
 * pour « Listes de sanctions et PPE > Importer » de l'administration NTÊMO.
 *
 *   curl -L -o consolidated.xml https://scsanctions.un.org/resources/xml/en/consolidated.xml
 *   node admin-tools/liste-onu.mjs consolidated.xml > liste-onu.csv
 *
 * Choix (le criblage compare des clients, donc des personnes physiques) :
 * - seules les PERSONNES sont reprises ; les entités (sociétés, groupes) sont comptées, pas exportées ;
 * - alias de qualité « Good », « a.k.a. » et « f.k.a. » ; les alias « Low » (trop vagues) sont écartés ;
 * - date de naissance reprise seulement si la liste en donne UNE, exacte. Une date approximative
 *   ou plusieurs dates possibles laissent le champ vide : sinon, une date différente chez le client
 *   écarterait à tort la correspondance (règle « homonyme écarté »).
 * Ne fait aucun appel réseau et n'écrit rien en ligne.
 */
import { readFileSync } from 'node:fs';

const fichier = process.argv[2];
if (!fichier) {
  console.error('Usage : node admin-tools/liste-onu.mjs consolidated.xml > liste-onu.csv');
  process.exit(1);
}
const xml = readFileSync(fichier, 'utf8');
if (!xml.includes('<CONSOLIDATED_LIST')) {
  console.error('Ce fichier n’est pas la liste consolidée de l’ONU.');
  process.exit(1);
}

const entites = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };
const texte = (v) => v.replace(/&(amp|lt|gt|quot|apos);/g, (e) => entites[e]).replace(/\s+/g, ' ').trim();
const blocs = (src, balise) => [...src.matchAll(new RegExp(`<${balise}>([\\s\\S]*?)</${balise}>`, 'g'))].map((m) => m[1]);
const champ = (src, balise) => {
  const m = src.match(new RegExp(`<${balise}>([\\s\\S]*?)</${balise}>`));
  return m ? texte(m[1]) : '';
};
const cellule = (v) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

const genere = xml.match(/dateGenerated="(\d{4}-\d{2}-\d{2})/)?.[1] ?? 'date inconnue';
const source = `ONU - Liste consolidée du Conseil de sécurité (${genere})`;
const lignes = [['liste', 'nom_complet', 'alias', 'date_naissance', 'nationalite', 'fonction', 'source', 'reference'].join(';')];
const stats = { personnes: 0, sansDate: 0, aliasEcartes: 0 };

for (const p of blocs(xml, 'INDIVIDUAL')) {
  const nom = ['FIRST_NAME', 'SECOND_NAME', 'THIRD_NAME', 'FOURTH_NAME'].map((b) => champ(p, b)).filter(Boolean).join(' ');
  if (!nom) continue;
  const alias = new Set();
  for (const a of blocs(p, 'INDIVIDUAL_ALIAS')) {
    const n = champ(a, 'ALIAS_NAME');
    if (!n) continue;
    if (champ(a, 'QUALITY') === 'Low') {
      stats.aliasEcartes++;
      continue;
    }
    if (n.toUpperCase() !== nom.toUpperCase()) alias.add(n.replace(/\|/g, ' '));
  }
  const dates = blocs(p, 'INDIVIDUAL_DATE_OF_BIRTH');
  const exacte = dates.length === 1 && champ(dates[0], 'TYPE_OF_DATE') === 'EXACT' ? champ(dates[0], 'DATE') : '';
  const naissance = /^\d{4}-\d{2}-\d{2}$/.test(exacte) ? exacte : '';
  if (!naissance) stats.sansDate++;
  const nationalite = blocs(p, 'NATIONALITY').flatMap((n) => blocs(n, 'VALUE').map(texte)).join(', ');
  const fonction = blocs(p, 'DESIGNATION').flatMap((d) => blocs(d, 'VALUE').map(texte)).join(', ');
  const reference = [champ(p, 'REFERENCE_NUMBER'), champ(p, 'UN_LIST_TYPE')].filter(Boolean).join(' / ');
  lignes.push(['SANCTIONS', nom, [...alias].join('|'), naissance, nationalite, fonction.slice(0, 200), source, reference].map(cellule).join(';'));
  stats.personnes++;
}

process.stdout.write('﻿' + lignes.join('\n') + '\n');
console.error(
  `✔ ${stats.personnes} personnes (liste du ${genere}), dont ${stats.sansDate} sans date de naissance unique et exacte ; ` +
    `${stats.aliasEcartes} alias de faible qualité écartés ; ${blocs(xml, 'ENTITY').length} entités non reprises.`,
);
