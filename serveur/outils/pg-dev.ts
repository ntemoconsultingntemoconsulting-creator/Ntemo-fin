/**
 * PostgreSQL de DÉVELOPPEMENT pour le registre (à côté des émulateurs Firebase).
 * Les données restent dans serveur/.pg-dev (ignoré par Git) d'une session à l'autre.
 *
 *   node outils/pg-dev.ts demarrer   → crée la base au besoin, la démarre (port 5433, localhost
 *                                       seulement), écrit serveur/.env.local pour les Cloud Functions
 *   node outils/pg-dev.ts arreter
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';

const executer = promisify(execFile);
const RACINE = fileURLToPath(new URL('../', import.meta.url));
const DOSSIER = `${RACINE}.pg-dev`;
const DONNEES = `${DOSSIER}/donnees`;
const PORT = 5433;
const URL_REGISTRE = `postgresql://postgres@localhost:${PORT}/ntemo`;

const commande = process.argv[2];
if (commande === 'arreter') {
  await executer('pg_ctl', ['-D', DONNEES, '-m', 'fast', 'stop']).catch(() => {});
  console.log('✔ PostgreSQL de développement arrêté.');
} else if (commande === 'demarrer') {
  if (!existsSync(DONNEES)) {
    // Authentification « trust » acceptable ici : écoute sur localhost uniquement, données fictives.
    await executer('initdb', ['-D', DONNEES, '-U', 'postgres', '--auth=trust', '-E', 'UTF8', '--no-locale']);
    console.log('✔ Base de développement créée dans serveur/.pg-dev');
  }
  const etat = await executer('pg_ctl', ['-D', DONNEES, 'status']).then(() => 'actif', () => 'arrete');
  if (etat === 'arrete') {
    await executer('pg_ctl', ['-D', DONNEES, '-l', `${DOSSIER}/pg.log`, '-w', '-o', `-p ${PORT} -k ${DOSSIER} -c listen_addresses=localhost`, 'start']);
  }
  const admin = new pg.Client({ host: 'localhost', port: PORT, user: 'postgres', database: 'postgres' });
  await admin.connect();
  const existe = await admin.query(`SELECT 1 FROM pg_database WHERE datname = 'ntemo'`);
  if (!existe.rowCount) await admin.query('CREATE DATABASE ntemo');
  await admin.end();
  await writeFile(`${RACINE}.env.local`, `# Écrit par outils/pg-dev.ts : registre local pour l'émulateur des Cloud Functions.\nREGISTRE_URL=${URL_REGISTRE}\n`);
  console.log(`✔ PostgreSQL de développement actif : ${URL_REGISTRE}`);
} else {
  console.log('Usage : node outils/pg-dev.ts demarrer | arreter');
  process.exitCode = 1;
}
