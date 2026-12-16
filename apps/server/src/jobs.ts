import type { FastifyInstance } from 'fastify';
import { HOUR, MINUTE } from './lib/time';

interface Job {
  name: string;
  every: number;
  run: () => Promise<unknown>;
}

/**
 * Periodic background work. Each run takes a Postgres advisory lock so that only one server
 * instance runs a given job at a time.
 */
export function startJobs(app: FastifyInstance): () => void {
  const svc = app.services;
  const db = svc.ctx.db;
  const jobs: Job[] = [
    { name: 'billing-expiry', every: HOUR, run: () => svc.billing.runExpiryJob() },
    { name: 'email-digests', every: 10 * MINUTE, run: () => svc.notifications.sendDigests() },
    { name: 'prune-history', every: 6 * HOUR, run: () => svc.projects.pruneHistory() },
    {
      name: 'cleanup-tokens',
      every: HOUR,
      run: async () => {
        await db.exec(`DELETE FROM oauth_states WHERE expires_at < now()`);
        await db.exec(`DELETE FROM oauth_codes WHERE expires_at < now() - interval '1 day'`);
        await db.exec(`DELETE FROM email_tokens WHERE expires_at < now() - interval '7 days'`);
        await db.exec(`DELETE FROM refresh_tokens WHERE expires_at < now() - interval '1 day'`);
        await db.exec(`DELETE FROM sessions WHERE (revoked_at IS NOT NULL AND revoked_at < now() - interval '30 days') OR expires_at < now() - interval '30 days'`);
        await db.exec(`DELETE FROM connector_deliveries WHERE created_at < now() - interval '30 days'`);
        await db.exec(`DELETE FROM notifications WHERE created_at < now() - interval '180 days'`);
      },
    },
  ];

  const timers: NodeJS.Timeout[] = [];
  const running = new Set<string>();
  const runJob = async (job: Job) => {
    if (running.has(job.name)) return;
    running.add(job.name);
    const client = await db.pool.connect().catch(() => null);
    if (!client) {
      running.delete(job.name);
      return;
    }
    try {
      const { rows } = await client.query<{ ok: boolean }>('SELECT pg_try_advisory_lock(hashtext($1)) AS ok', [`job:${job.name}`]);
      if (!rows[0]?.ok) return;
      try {
        const result = await job.run();
        app.log.debug({ job: job.name, result }, 'job finished');
      } finally {
        await client.query('SELECT pg_advisory_unlock(hashtext($1))', [`job:${job.name}`]);
      }
    } catch (err) {
      app.log.error({ err, job: job.name }, 'job failed');
    } finally {
      client.release();
      running.delete(job.name);
    }
  };

  for (const job of jobs) {
    // First run shortly after start, then on the interval.
    const first = setTimeout(() => void runJob(job), 30_000 + Math.floor(Math.random() * 30_000));
    const t = setInterval(() => void runJob(job), job.every);
    first.unref();
    t.unref();
    timers.push(first, t);
  }
  return () => timers.forEach((t) => clearTimeout(t));
}
