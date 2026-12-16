import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from './db';

/** Directory holding the *.sql migrations (src/db/migrations in dev, dist/migrations when bundled). */
export function migrationsDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [join(here, 'migrations'), join(here, '..', 'migrations'), join(here, 'db', 'migrations'), join(here, '..', 'src', 'db', 'migrations')];
  for (const c of candidates) if (existsSync(c)) return c;
  throw new Error(`migrations directory not found (looked in ${candidates.join(', ')})`);
}

/**
 * Apply pending SQL migrations in file-name order. Each file runs in its own transaction and is
 * recorded in `schema_migrations`. An advisory lock keeps concurrent servers from racing.
 */
export async function migrate(db: Db, opts: { dir?: string; log?: (msg: string) => void } = {}): Promise<string[]> {
  const dir = opts.dir ?? migrationsDir();
  const log = opts.log ?? (() => undefined);
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const applied: string[] = [];
  const client = await db.pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(7262017)');
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await client.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = await readFile(join(dir, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        applied.push(file);
        log(`applied migration ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`migration ${file} failed: ${(err as Error).message}`);
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(7262017)').catch(() => undefined);
    client.release();
  }
  return applied;
}

// CLI: `pnpm migrate` (tsx src/db/migrate.ts) or `node dist/migrate.js`.
// The check is on the script name so the bundled server (dist/index.js) never runs this block.
const invokedDirectly = /[\\/]migrate\.(ts|js|mjs)$/.test(process.argv[1] ?? '');
if (invokedDirectly) {
  const { config: loadDotenv } = await import('dotenv');
  loadDotenv();
  const { loadConfig } = await import('../config');
  const { Db } = await import('./db');
  const cfg = loadConfig();
  const db = new Db({ connectionString: cfg.databaseUrl, ssl: cfg.databaseSsl, max: 2 });
  try {
    const applied = await migrate(db, { log: (m) => console.log(m) });
    console.log(applied.length ? `${applied.length} migration(s) applied` : 'database is up to date');
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 1;
  } finally {
    await db.close();
  }
}
