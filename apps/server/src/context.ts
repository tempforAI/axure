import type { FastifyBaseLogger } from 'fastify';
import type { Config } from './config';
import type { Db } from './db/db';
import type { Mailer } from './lib/mailer';
import type { HttpTransport, Resolver } from './lib/ssrf';
import type { PubSub } from './realtime/pubsub';

/** External dependencies of the app; everything that talks to the outside world can be replaced in tests. */
export interface AppDeps {
  db: Db;
  /** fetch used for OAuth providers, Stripe, WeChat Pay, Alipay and Slack. */
  fetch?: typeof fetch;
  mailer?: Mailer;
  /** Transport for connector deliveries (defaults to the SSRF-safe https transport). */
  webhookTransport?: HttpTransport;
  /** DNS resolver used to validate webhook URLs when they are saved. */
  resolver?: Resolver;
  pubsub?: PubSub;
  now?: () => Date;
  /** Pass false to silence request logs (tests). */
  logger?: boolean;
}

export interface Ctx {
  config: Config;
  db: Db;
  fetch: typeof fetch;
  mailer: Mailer;
  webhookTransport: HttpTransport;
  resolver?: Resolver;
  now: () => Date;
  log: FastifyBaseLogger;
}

/** Request metadata recorded on sessions and audit logs. */
export interface ReqMeta {
  ip: string;
  userAgent: string;
}
