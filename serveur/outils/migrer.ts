/**
 * Applique au registre les fichiers sql/NNN_*.sql pas encore appliqués (sans rien supprimer).
 * En ligne, passer par le proxy Cloud SQL ouvert en local, le mot de passe dans PGPASSWORD :
 *
 *   REGISTRE_URL="postgresql://postgres@127.0.0.1:5434/ntemo?sslmode=disable" node outils/migrer.ts
 */
import { creerPool, migrer } from '../src/base.ts';

const url = process.env.REGISTRE_URL;
if (!url) {
  console.error('REGISTRE_URL manquante.');
  process.exit(1);
}
const pool = creerPool(url);
try {
  const appliquees = await migrer(pool);
  console.log(appliquees.length ? `✔ Appliquées : ${appliquees.join(', ')}` : '✔ Registre déjà à jour.');
  const n = await pool.query(`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'registre'`);
  console.log(`✔ ${n.rows[0].n} tables dans le schéma registre.`);
} finally {
  await pool.end();
}
