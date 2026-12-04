import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export type Pool = pg.Pool;
export type Client = pg.PoolClient;

/** BIGINT (montants en FCFA) lu en nombre JavaScript : sûr jusqu'à 9 × 10^15 FCFA. */
pg.types.setTypeParser(20, (v) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n)) throw new Error(`Montant hors limites : ${v}`);
  return n;
});

export function creerPool(chaineConnexion: string): Pool {
  return new pg.Pool({ connectionString: chaineConnexion, max: 10, options: '-c search_path=registre' });
}

/**
 * Pool vers l'instance Cloud SQL, par le connecteur officiel : TLS et autorisation par le compte de
 * service du serveur (rôle « Client Cloud SQL »), sans réseau autorisé ouvert sur l'instance.
 */
export async function creerPoolCloudSql(instance: string, utilisateur: string, motDePasse: string, base: string): Promise<Pool> {
  const { Connector, IpAddressTypes } = await import('@google-cloud/cloud-sql-connector');
  const connecteur = new Connector();
  const options = await connecteur.getOptions({ instanceConnectionName: instance, ipType: IpAddressTypes.PUBLIC });
  return new pg.Pool({ ...options, user: utilisateur, password: motDePasse, database: base, max: 10, options: '-c search_path=registre' });
}

/** Interblocage ou conflit de sérialisation : la transaction peut être rejouée telle quelle. */
const REJOUABLE = new Set(['40P01', '40001']);

/**
 * Exécute `fn` dans une transaction : tout est validé ensemble, ou rien (en cas d'erreur).
 * Les contrôles différés du registre (équilibre des écritures) s'exécutent au COMMIT.
 * En cas d'interblocage, la transaction est rejouée (jusqu'à 5 fois) : c'est sans danger car
 * chaque opération du registre est idempotente (référence unique).
 */
export async function enTransaction<T>(pool: Pool, fn: (c: Client) => Promise<T>): Promise<T> {
  for (let essai = 1; ; essai++) {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const resultat = await fn(c);
      await c.query('COMMIT');
      return resultat;
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      const code = (e as { code?: string }).code;
      if (code && REJOUABLE.has(code) && essai < 5) {
        await new Promise((r) => setTimeout(r, 5 * essai + Math.random() * 20));
        continue;
      }
      throw e;
    } finally {
      c.release();
    }
  }
}

const DOSSIER_SQL = fileURLToPath(new URL('../sql/', import.meta.url));

/** Applique, dans l'ordre, les fichiers sql/NNN_*.sql pas encore appliqués. Chaque fichier = une transaction. */
export async function migrer(pool: Pool): Promise<string[]> {
  await pool.query(`CREATE SCHEMA IF NOT EXISTS registre;
    CREATE TABLE IF NOT EXISTS registre.migrations (nom text PRIMARY KEY, appliquee_le timestamptz NOT NULL DEFAULT now())`);
  const fichiers = (await readdir(DOSSIER_SQL)).filter((f) => /^\d{3}_.+\.sql$/.test(f)).sort();
  const appliquees: string[] = [];
  for (const f of fichiers) {
    await enTransaction(pool, async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(4207)');
      const deja = await c.query('SELECT 1 FROM registre.migrations WHERE nom = $1', [f]);
      if (deja.rowCount) return;
      await c.query(await readFile(DOSSIER_SQL + f, 'utf8'));
      await c.query('INSERT INTO registre.migrations (nom) VALUES ($1)', [f]);
      appliquees.push(f);
    });
  }
  return appliquees;
}
