import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import formbody from '@fastify/formbody';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import type { Config } from './config';
import type { AppDeps, Ctx } from './context';
import { HttpError } from './lib/errors';
import { createMailer } from './lib/mailer';
import { createSafeTransport } from './lib/ssrf';
import { InMemoryPubSub } from './realtime/pubsub';
import { authRoutes } from './routes/auth';
import { billingRoutes, billingWebhookRoutes } from './routes/billing';
import { commentRoutes } from './routes/comments';
import { connectorRoutes } from './routes/connectors';
import { enterpriseRoutes } from './routes/enterprise';
import { meRoutes } from './routes/me';
import { notificationRoutes } from './routes/notifications';
import { projectRoutes } from './routes/projects';
import { realtimeRoutes } from './routes/realtime';
import { shareRoutes } from './routes/shares';
import { workspaceRoutes } from './routes/workspaces';
import { createServices, type Services } from './services';

declare module 'fastify' {
  interface FastifyInstance {
    services: Services;
  }
}

/** Origins allowed to call the API from a browser: the web app, configured origins and the desktop shells. */
export function corsOriginAllowed(config: Config, origin: string | undefined): boolean {
  if (!origin) return true;
  if (origin === 'null' || origin.startsWith('file://') || origin.startsWith('app://') || origin.startsWith(`${config.desktopScheme}://`)) return true;
  const allowed = [config.publicAppUrl, ...config.corsOrigins].map((o) => {
    try {
      return new URL(o).origin;
    } catch {
      return o;
    }
  });
  if (allowed.includes(origin) || config.corsOrigins.includes('*')) return true;
  if (!config.production && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  return false;
}

/**
 * Build the Fastify app. `index.ts` adds listening, graceful shutdown and scheduled jobs;
 * tests call this directly with a test database and mocked third-party HTTP.
 */
export async function buildApp(config: Config, deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: deps.logger === false ? false : { level: config.logLevel, redact: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-share-token"]'] },
    bodyLimit: config.bodyLimit,
    trustProxy: config.trustProxy,
    // Ids are short random strings; keep route params bounded.
    routerOptions: { maxParamLength: 300 },
  });

  const ctx: Ctx = {
    config,
    db: deps.db,
    fetch: deps.fetch ?? ((...a) => globalThis.fetch(...a)),
    mailer: deps.mailer ?? createMailer(config, (obj, msg) => app.log.info(obj, msg)),
    webhookTransport: deps.webhookTransport ?? createSafeTransport({ allowHttp: config.allowInsecureWebhooks }),
    resolver: deps.resolver,
    now: deps.now ?? (() => new Date()),
    log: app.log,
  };
  const pubsub = deps.pubsub ?? new InMemoryPubSub();
  const svc = createServices(ctx, pubsub);
  app.decorate('services', svc);

  for (const w of config.warnings) app.log.warn(w);

  await app.register(cors, {
    origin: (origin, cb) => cb(null, corsOriginAllowed(config, origin)),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['authorization', 'content-type', 'x-share-token'],
    maxAge: 600,
  });
  await app.register(cookie);
  await app.register(formbody, { bodyLimit: 1024 * 1024 });
  await app.register(rateLimit, {
    global: false,
    allowList: () => !config.rateLimitEnabled,
    errorResponseBuilder: (_req, ctx) => ({ statusCode: 429, code: 'rate_limited', message: `Too many requests. Try again in ${Math.ceil(ctx.ttl / 1000)} seconds.` }),
  });
  await app.register(websocket, { options: { maxPayload: config.bodyLimit } });

  app.decorateRequest('auth', null);
  app.addHook('onRequest', async (req) => {
    const header = req.headers.authorization;
    let token: string | undefined;
    if (typeof header === 'string' && header.startsWith('Bearer ')) token = header.slice(7).trim();
    else if (req.routeOptions.config?.queryToken) token = (req.query as { token?: string } | undefined)?.token;
    if (token) req.auth = await svc.auth.authenticate(token);
  });

  app.setErrorHandler((err: FastifyError | HttpError, req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send(err.toBody());
    const e = err as FastifyError & { code?: string };
    if (e.statusCode === 429) return reply.status(429).send({ error: { code: 'rate_limited', message: e.message } });
    if (e.validation) return reply.status(400).send({ error: { code: 'validation_error', message: e.message, details: e.validation } });
    if (e.code === 'FST_ERR_CTP_BODY_TOO_LARGE') return reply.status(413).send({ error: { code: 'payload_too_large', message: 'Request body is too large.' } });
    if (e.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') return reply.status(415).send({ error: { code: 'unsupported_media_type', message: e.message } });
    if (e.statusCode && e.statusCode >= 400 && e.statusCode < 500) return reply.status(e.statusCode).send({ error: { code: (e.code ?? 'bad_request').toLowerCase(), message: e.message } });
    req.log.error({ err }, 'unhandled error');
    return reply.status(500).send({ error: { code: 'internal_error', message: 'Something went wrong on our side.' } });
  });
  app.setNotFoundHandler((req, reply) => reply.status(404).send({ error: { code: 'not_found', message: `No route for ${req.method} ${req.url.split('?')[0]}` } }));

  const health = async () => {
    const db = await deps.db.ping();
    return { ok: db, db, version: process.env.npm_package_version ?? '0.1.0', realtimeClients: svc.hub.size, selfHosted: config.selfHosted };
  };
  app.get('/health', health);

  const routes = { svc };
  await app.register(
    async (api) => {
      api.get('/health', health);
      for (const r of [authRoutes, meRoutes, workspaceRoutes, projectRoutes, shareRoutes, commentRoutes, notificationRoutes, connectorRoutes, billingRoutes, enterpriseRoutes, realtimeRoutes]) {
        await api.register(async (scope) => r(scope, routes));
      }
      await api.register(async (scope) => billingWebhookRoutes(scope, routes));
    },
    { prefix: '/api/v1' },
  );

  app.addHook('onClose', async () => {
    svc.hub.closeAll();
    await svc.notifications.flush();
    await pubsub.close();
  });

  return app;
}
