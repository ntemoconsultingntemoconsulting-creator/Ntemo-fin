/**
 * Relevé de compte marchand de DÉMONSTRATION, au format CSV d'un portail opérateur, fabriqué à
 * partir du registre de développement. Sert à essayer l'import du rapprochement.
 *
 *   node outils/releve-demo.ts AAAA-MM-JJ MTN|AIRTEL [--ecarts] > releve.csv
 *
 * --ecarts : le montant de la première ligne est modifié (+5 000) et une ligne inconnue du
 * registre est ajoutée : deux écarts à justifier.
 */
import { creerPool } from '../src/base.ts';

const [journee, operateur] = process.argv.slice(2);
const ecarts = process.argv.includes('--ecarts');
if (!/^\d{4}-\d{2}-\d{2}$/.test(journee ?? '') || !['MTN', 'AIRTEL'].includes(operateur ?? '')) {
  console.error('Usage : node outils/releve-demo.ts AAAA-MM-JJ MTN|AIRTEL [--ecarts]');
  process.exit(1);
}
const pool = creerPool(process.env.REGISTRE_URL ?? 'postgresql://postgres@localhost:5433/ntemo');
const r = await pool.query<{ quand: string; ref_operateur: string; type: string; montant: number }>(
  `SELECT to_char(terminee_le AT TIME ZONE 'Africa/Brazzaville', 'DD/MM/YYYY HH24:MI:SS') AS quand, ref_operateur, type, montant
     FROM operations WHERE operateur = $1 AND statut = 'REUSSIE' AND type IN ('DEPOT_MM', 'RETRAIT_MM')
      AND (terminee_le AT TIME ZONE 'Africa/Brazzaville')::date = $2::date ORDER BY terminee_le`,
  [operateur, journee],
);
await pool.end();
const lignes = r.rows.map((o) => ({ quand: o.quand, ref: o.ref_operateur, type: o.type === 'RETRAIT_MM' ? 'Décaissement' : 'Encaissement', montant: o.montant }));
if (ecarts && lignes.length) lignes[0].montant += 5000;
if (ecarts) {
  const [a, m, j] = journee.split('-');
  lignes.push({ quand: `${j}/${m}/${a} 12:00:00`, ref: `${operateur === 'MTN' ? 'MP' : 'AM'}${a.slice(2)}${m}${j}.INCONNU`, type: 'Encaissement', montant: 25000 });
}
const fcfa = (n: number) => new Intl.NumberFormat('fr-FR').format(n).replace(/\s/g, ' ');
console.log('Date;Référence;Type;Montant (XAF)');
for (const l of lignes) console.log(`${l.quand};${l.ref};${l.type};${fcfa(l.montant)}`);
