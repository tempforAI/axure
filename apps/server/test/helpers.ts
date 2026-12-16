import { randomBytes } from 'node:crypto';
import type { FastifyInstance, InjectOptions } from 'fastify';
import pg from 'pg';
import { afterAll, inject } from 'vitest';
import { buildApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { Db } from '../src/db/db';
import { migrate } from '../src/db/migrate';
import type { MailMessage, Mailer } from '../src/lib/mailer';
import type { HttpRequest, HttpResponse, Resolver } from '../src/lib/ssrf';
import { createProject } from '@prototyle/core';

/** Creates a fresh, migrated database for one test file. */
export async function createTestDb(): Promise<{ db: Db; url: string; drop: () => Promise<void> }> {
  const adminUrl = inject('databaseUrl');
  const name = `prototyle_test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const u = new URL(adminUrl);
  u.pathname = `/${name}`;
  const url = u.toString();
  const db = new Db({ connectionString: url, max: 10 });
  await migrate(db);
  return {
    db,
    url,
    drop: async () => {
      await db.close();
      const c = new pg.Client({ connectionString: adminUrl });
      await c.connect();
      await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await c.end();
    },
  };
}

/** fetch replacement: routes are matched by "METHOD url-prefix"; unmatched requests fail loudly (no real network). */
export type FetchHandler = (req: { url: URL; method: string; headers: Headers; body: string }) => Response | Promise<Response>;
export class MockFetch {
  routes: Array<{ method: string; prefix: string; handler: FetchHandler }> = [];
  calls: Array<{ method: string; url: string; body: string; headers: Headers }> = [];
  on(method: string, prefix: string, handler: FetchHandler): this {
    this.routes.unshift({ method: method.toUpperCase(), prefix, handler });
    return this;
  }
  reset(): void {
    this.routes = [];
    this.calls = [];
  }
  fetch: typeof fetch = async (input, init) => {
    const req = input instanceof Request ? input : null;
    const url = new URL(req ? req.url : String(input));
    const method = (init?.method ?? req?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers ?? req?.headers);
    let body = '';
    if (init?.body != null) body = typeof init.body === 'string' ? init.body : init.body instanceof URLSearchParams ? init.body.toString() : await new Response(init.body as BodyInit).text();
    else if (req) body = await req.text();
    this.calls.push({ method, url: url.toString(), body, headers });
    // Longest matching prefix wins; among equals the most recently registered.
    const route = this.routes
      .filter((r) => r.method === method && url.toString().startsWith(r.prefix))
      .sort((a, b) => b.prefix.length - a.prefix.length)[0];
    if (!route) throw new Error(`Unexpected outbound request in test: ${method} ${url}`);
    return route.handler({ url, method, headers, body });
  };
}

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } });

export class CaptureMailer implements Mailer {
  sent: MailMessage[] = [];
  async send(msg: MailMessage): Promise<void> {
    this.sent.push(msg);
  }
  to(email: string): MailMessage[] {
    return this.sent.filter((m) => (Array.isArray(m.to) ? m.to : [m.to]).includes(email));
  }
}

export class CaptureTransport {
  requests: HttpRequest[] = [];
  respond: (req: HttpRequest) => HttpResponse = () => ({ status: 200, body: '{"code":0,"errcode":0,"StatusCode":0}' });
  transport = async (req: HttpRequest): Promise<HttpResponse> => {
    this.requests.push(req);
    return this.respond(req);
  };
}

/** DNS stub: every hostname resolves to a public address unless listed. */
export function stubResolver(map: Record<string, string[]> = {}): Resolver {
  return async (host) => map[host] ?? ['93.184.216.34'];
}

export interface TestApp {
  app: FastifyInstance;
  config: Config;
  db: Db;
  fetch: MockFetch;
  mailer: CaptureMailer;
  hooks: CaptureTransport;
  now: { value: Date | null };
}

/** Builds the app against a per-file database. Call in beforeAll; the app is closed after the file. */
export async function createTestApp(env: Record<string, string> = {}): Promise<TestApp> {
  const { db, drop } = await createTestDb();
  const config = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    JWT_SECRET: 'test-secret-test-secret-test-secret-1234',
    PUBLIC_API_URL: 'http://api.test',
    PUBLIC_APP_URL: 'http://app.test',
    RATE_LIMIT_ENABLED: 'false',
    JOBS_ENABLED: 'false',
    ...env,
  });
  const mf = new MockFetch();
  const mailer = new CaptureMailer();
  const hooks = new CaptureTransport();
  const now = { value: null as Date | null };
  const app = await buildApp(config, {
    db,
    fetch: mf.fetch,
    mailer,
    webhookTransport: hooks.transport,
    resolver: stubResolver({ 'internal.example.com': ['10.0.0.5'] }),
    now: () => now.value ?? new Date(),
    logger: false,
  });
  app.services.connectors.retryDelays = [0, 0];
  await app.ready();
  afterAll(async () => {
    await app.close();
    await drop();
  });
  return { app, config, db, fetch: mf, mailer, hooks, now };
}

export interface Res<T = any> {
  status: number;
  body: T;
  headers: Record<string, string | string[] | undefined>;
}

export async function call<T = any>(app: FastifyInstance, method: InjectOptions['method'], url: string, opts: { token?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<Res<T>> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  const r = await app.inject({ method, url: url.startsWith('/api/') || url === '/health' ? url : `/api/v1${url}`, headers, payload: opts.body as InjectOptions['payload'] });
  let body: any = r.body;
  if ((r.headers['content-type'] ?? '').toString().includes('json') && r.body) body = JSON.parse(r.body);
  return { status: r.statusCode, body, headers: r.headers as Res['headers'] };
}

let counter = 0;
export interface TestUser {
  token: string;
  refreshToken: string;
  user: { id: string; email: string; name: string };
  workspaceId: string;
}

export async function registerUser(app: FastifyInstance, opts: { email?: string; name?: string; password?: string } = {}): Promise<TestUser> {
  counter += 1;
  const email = opts.email ?? `user${counter}-${randomBytes(3).toString('hex')}@example.com`;
  const r = await call(app, 'POST', '/auth/register', { body: { email, password: opts.password ?? 'correct horse battery', name: opts.name ?? `User ${counter}` } });
  if (r.status !== 200 && r.status !== 201) throw new Error(`register failed: ${r.status} ${JSON.stringify(r.body)}`);
  const ws = await call(app, 'GET', '/workspaces', { token: r.body.accessToken });
  const personal = ws.body.find((w: any) => w.kind === 'personal') ?? ws.body[0];
  return { token: r.body.accessToken, refreshToken: r.body.refreshToken, user: r.body.user, workspaceId: personal.id };
}

export function newProject(name = 'Test project') {
  return createProject(name);
}

/** Creates a team workspace on a paid plan and returns its id. */
export async function teamWorkspace(t: TestApp, owner: TestUser, plan: 'free' | 'pro' | 'team' | 'enterprise' = 'team', seats = 10): Promise<string> {
  const r = await call(t.app, 'POST', '/workspaces', { token: owner.token, body: { name: 'Acme' } });
  if (r.status >= 300) throw new Error(`create workspace failed: ${JSON.stringify(r.body)}`);
  if (plan !== 'free') await t.app.services.billing.forceSubscription(r.body.id, { plan, seats, status: 'active', periodEnd: new Date(Date.now() + 30 * 86_400_000) });
  return r.body.id;
}

/** Invites `user` into a workspace and accepts. */
export async function addMember(t: TestApp, owner: TestUser, workspaceId: string, user: TestUser, role = 'editor'): Promise<void> {
  const inv = await call(t.app, 'POST', `/workspaces/${workspaceId}/invitations`, { token: owner.token, body: { emails: [user.user.email], role } });
  if (inv.status >= 300) throw new Error(`invite failed: ${JSON.stringify(inv.body)}`);
  const mail = t.mailer.to(user.user.email).at(-1)!;
  const token = /#\/invite\/([A-Za-z0-9_-]+)/.exec(mail.text)![1]!;
  const acc = await call(t.app, 'POST', `/invitations/${token}/accept`, { token: user.token });
  if (acc.status >= 300) throw new Error(`accept failed: ${JSON.stringify(acc.body)}`);
}
