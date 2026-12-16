import { config as loadDotenv } from 'dotenv';
import { buildApp } from './app';
import { loadConfig } from './config';
import { Db } from './db/db';
import { migrate } from './db/migrate';
import { startJobs } from './jobs';

loadDotenv();

async function main() {
  const config = loadConfig();
  const db = new Db({ connectionString: config.databaseUrl, max: config.databasePoolMax, ssl: config.databaseSsl });
  const app = await buildApp(config, { db });

  if (process.env.MIGRATE_ON_START !== 'false') {
    const applied = await migrate(db, { log: (m) => app.log.info(m) });
    if (applied.length) app.log.info({ applied }, 'database migrated');
  }

  const stopJobs = config.jobsEnabled ? startJobs(app) : () => undefined;
  await app.listen({ host: config.host, port: config.port });

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    app.log.info({ signal }, 'shutting down');
    const force = setTimeout(() => process.exit(1), 15_000);
    force.unref();
    try {
      stopJobs();
      await app.close();
      await db.close();
      process.exit(0);
    } catch (err) {
      app.log.error({ err }, 'shutdown failed');
      process.exit(1);
    }
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
