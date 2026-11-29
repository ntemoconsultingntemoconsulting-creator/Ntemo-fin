/**
 * PostgreSQL jetable pour les tests : une instance locale dans un dossier temporaire,
 * détruite à la fin. Nécessite les binaires initdb et pg_ctl (PostgreSQL ≥ 15).
 * Si PG_TEST_URL est défini (ex. en intégration continue), cette base est utilisée à la place.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import pg from 'pg';

const executer = promisify(execFile);

export interface PgTemporaire {
  url: string;
  arreter: () => Promise<void>;
}

export async function demarrerPostgres(): Promise<PgTemporaire> {
  if (process.env.PG_TEST_URL) return { url: process.env.PG_TEST_URL, arreter: async () => {} };
  const dossier = await mkdtemp(join(tmpdir(), 'ntemo-pg-'));
  const donnees = join(dossier, 'donnees');
  const port = 20000 + Math.floor(Math.random() * 20000);
  await executer('initdb', ['-D', donnees, '-U', 'postgres', '--auth=trust', '-E', 'UTF8', '--no-locale']);
  await executer('pg_ctl', ['-D', donnees, '-l', join(dossier, 'pg.log'), '-w', '-o', `-p ${port} -k ${dossier} -c listen_addresses=''`, 'start']);
  const base = `ntemo_test`;
  const admin = new pg.Client({ host: dossier, port, user: 'postgres', database: 'postgres' });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${base}`);
  await admin.end();
  return {
    url: `postgresql://postgres@localhost:${port}/${base}?host=${encodeURIComponent(dossier)}`,
    arreter: async () => {
      await executer('pg_ctl', ['-D', donnees, '-m', 'immediate', 'stop']).catch(() => {});
      await rm(dossier, { recursive: true, force: true });
    },
  };
}
