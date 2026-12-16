import pg from 'pg';

/** Anything that can run a query: the pool or a client inside a transaction. */
export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  exec(sql: string, params?: unknown[]): Promise<number>;
}

// Parse BIGINT counters as numbers (values used here stay far below 2^53).
pg.types.setTypeParser(20, (v) => Number.parseInt(v, 10));
// NUMERIC as number.
pg.types.setTypeParser(1700, (v) => Number.parseFloat(v));

class ClientQueryable implements Queryable {
  constructor(protected client: pg.PoolClient | pg.Pool) {}
  async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    const r = await this.client.query(sql, params as unknown[]);
    return r.rows as T[];
  }
  async one<T>(sql: string, params: unknown[] = []): Promise<T | null> {
    const r = await this.client.query(sql, params as unknown[]);
    return (r.rows[0] as T | undefined) ?? null;
  }
  async exec(sql: string, params: unknown[] = []): Promise<number> {
    const r = await this.client.query(sql, params as unknown[]);
    return r.rowCount ?? 0;
  }
}

export class Tx extends ClientQueryable {}

export class Db extends ClientQueryable {
  readonly pool: pg.Pool;
  constructor(opts: { connectionString: string; max?: number; ssl?: boolean }) {
    const pool = new pg.Pool({ connectionString: opts.connectionString, max: opts.max ?? 20, ssl: opts.ssl ? { rejectUnauthorized: false } : undefined });
    super(pool);
    this.pool = pool;
    pool.on('error', () => {
      /* idle client errors are reported by the next query */
    });
  }

  /** Run `fn` in a transaction; it is rolled back if `fn` throws. */
  async tx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const out = await fn(new Tx(client));
      await client.query('COMMIT');
      return out;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async ping(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  close(): Promise<void> {
    return this.pool.end();
  }
}
