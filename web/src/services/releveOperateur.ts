/**
 * Lecture du relevé CSV d'un compte marchand (portail MTN MoMo ou Airtel Money) pour le rapprochement.
 * Tolérant sur la forme (séparateur, intitulés de colonnes, format de date, espaces dans les montants),
 * strict sur le fond : une ligne illisible bloque l'import, avec son numéro.
 * Sans dépendance : testé dans releveOperateur.test.ts.
 */

export interface LigneReleveLue {
  ref_operateur: string;
  sens: 'ENTREE' | 'SORTIE';
  montant: number;
  /** ISO 8601 avec le fuseau de Brazzaville (+01:00). */
  horodatage: string;
}

export interface ResultatLecture {
  lignes: LigneReleveLue[];
  erreurs: string[];
}

const COLONNES = {
  date: /date|horodatage|heure/i,
  ref: /r[ée]f|transaction|identifiant|\bid\b/i,
  type: /type|op[ée]ration|sens|nature/i,
  montant: /montant|amount|valeur/i,
};
const ENTREE = /encaiss|d[ée]p[oô]t|cr[ée]dit|entr[ée]e|cash.?in|re[çc]u/i;
const SORTIE = /d[ée]caiss|retrait|d[ée]bit|sortie|cash.?out|paiement|vers[ée]/i;

/** Découpe une ligne CSV (guillemets doublés gérés). */
function decouper(ligne: string, sep: string): string[] {
  const cellules: string[] = [];
  let cour = '';
  let guillemets = false;
  for (let i = 0; i < ligne.length; i++) {
    const c = ligne[i];
    if (c === '"') {
      if (guillemets && ligne[i + 1] === '"') {
        cour += '"';
        i++;
      } else guillemets = !guillemets;
    } else if (c === sep && !guillemets) {
      cellules.push(cour.trim());
      cour = '';
    } else cour += c;
  }
  cellules.push(cour.trim());
  return cellules;
}

/** « 28/11/2026 09:15:40 », « 28/11/2026 09:15 » ou ISO → ISO à l'heure de Brazzaville. */
export function lireDate(t: string): string | null {
  const fr = /^(\d{2})\/(\d{2})\/(\d{4})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(t);
  if (fr) return `${fr[3]}-${fr[2]}-${fr[1]}T${fr[4]}:${fr[5]}:${fr[6] ?? '00'}+01:00`;
  const iso = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/.exec(t);
  if (iso) return iso[3] ? t.replace(' ', 'T') : `${t.replace(' ', 'T')}${iso[1] ? '' : ':00'}+01:00`;
  return null;
}

/** « 50 000 », « 50000 », « 50 000,00 » → 50000 ; null si ce n'est pas un montant entier positif en FCFA. */
export function lireMontant(t: string): number | null {
  const net = t.replace(/[\s  ]|XAF|FCFA/gi, '').replace(/,00$|\.00$/, '');
  if (!/^\d+$/.test(net)) return null;
  const n = Number(net);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function lireReleve(texte: string): ResultatLecture {
  const lignesBrutes = texte.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lignesBrutes.length === 0) return { lignes: [], erreurs: ['Fichier vide.'] };
  const sep = (lignesBrutes[0].match(/;/g)?.length ?? 0) >= (lignesBrutes[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  const entete = decouper(lignesBrutes[0], sep);
  const idx = Object.fromEntries(Object.entries(COLONNES).map(([k, re]) => [k, entete.findIndex((h) => re.test(h))])) as Record<keyof typeof COLONNES, number>;
  const manquantes = Object.entries(idx).filter(([, i]) => i < 0).map(([k]) => ({ date: 'Date', ref: 'Référence', type: 'Type', montant: 'Montant' })[k]);
  if (manquantes.length) return { lignes: [], erreurs: [`Colonne(s) introuvable(s) : ${manquantes.join(', ')}. En-tête attendu : Date;Référence;Type;Montant.`] };

  const lignes: LigneReleveLue[] = [];
  const erreurs: string[] = [];
  lignesBrutes.slice(1).forEach((brute, i) => {
    const n = i + 2;
    const c = decouper(brute, sep);
    const horodatage = lireDate(c[idx.date] ?? '');
    const montant = lireMontant(c[idx.montant] ?? '');
    const ref = (c[idx.ref] ?? '').trim();
    const type = c[idx.type] ?? '';
    const sens = SORTIE.test(type) ? 'SORTIE' : ENTREE.test(type) ? 'ENTREE' : null;
    const pb = [!horodatage && 'date illisible', !ref && 'référence manquante', !sens && `type « ${type} » inconnu`, !montant && 'montant invalide'].filter(Boolean);
    if (pb.length) erreurs.push(`Ligne ${n} : ${pb.join(', ')}.`);
    else lignes.push({ ref_operateur: ref, sens: sens!, montant: montant!, horodatage: horodatage! });
  });
  return { lignes, erreurs };
}
