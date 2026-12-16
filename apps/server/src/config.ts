import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { OAuthProvider, PaymentProvider } from '@prototyle/api';

/**
 * Server configuration, read from environment variables (see .env.example).
 * Every third-party integration is optional: a feature is enabled only when all of its keys are present.
 */

const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? def : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));
const int = (def: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? def : Number.parseInt(v, 10)))
    .pipe(z.number().int());
const opt = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === '' ? undefined : v));
const list = z
  .string()
  .optional()
  .transform((v) =>
    (v ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
/** PEM keys are often pasted into .env with literal "\n" sequences. */
const pem = opt.transform((v) => (v ? v.replace(/\\n/g, '\n') : undefined));

const EnvSchema = z.object({
  NODE_ENV: z.string().optional().default('development'),
  HOST: z.string().optional().default('0.0.0.0'),
  PORT: int(4000),
  LOG_LEVEL: z.string().optional().default('info'),
  DATABASE_URL: z.string().optional().default('postgres://postgres:postgres@localhost:5432/prototyle'),
  DATABASE_POOL_MAX: int(20),
  DATABASE_SSL: bool(false),
  PUBLIC_API_URL: z.string().optional().default('http://localhost:4000'),
  PUBLIC_APP_URL: z.string().optional().default('http://localhost:5173'),
  CORS_ORIGINS: list,
  DESKTOP_SCHEME: z.string().optional().default('prototyle'),
  TRUST_PROXY: bool(false),
  BODY_LIMIT_MB: int(50),

  JWT_SECRET: opt,
  ENCRYPTION_KEY: opt,
  ACCESS_TOKEN_TTL: int(900),
  REFRESH_TOKEN_TTL_DAYS: int(30),
  PASSWORD_LOGIN: bool(true),
  REQUIRE_EMAIL_VERIFICATION: bool(false),

  SMTP_HOST: opt,
  SMTP_PORT: int(587),
  SMTP_SECURE: bool(false),
  SMTP_USER: opt,
  SMTP_PASS: opt,
  MAIL_FROM: z.string().optional().default('Prototyle <no-reply@prototyle.local>'),
  MAIL_SALES: opt,

  GOOGLE_CLIENT_ID: opt,
  GOOGLE_CLIENT_SECRET: opt,
  APPLE_CLIENT_ID: opt,
  APPLE_TEAM_ID: opt,
  APPLE_KEY_ID: opt,
  APPLE_PRIVATE_KEY: pem,
  WECHAT_APP_ID: opt,
  WECHAT_APP_SECRET: opt,
  ALIPAY_APP_ID: opt,
  ALIPAY_PRIVATE_KEY: pem,
  ALIPAY_PUBLIC_KEY: pem,
  ALIPAY_GATEWAY: z.string().optional().default('https://openapi.alipay.com/gateway.do'),
  ALIPAY_PAY_APP_ID: opt,
  ALIPAY_PAY_PRIVATE_KEY: pem,
  ALIPAY_PAY_PUBLIC_KEY: pem,
  FACEBOOK_APP_ID: opt,
  FACEBOOK_APP_SECRET: opt,
  GITHUB_CLIENT_ID: opt,
  GITHUB_CLIENT_SECRET: opt,
  MICROSOFT_CLIENT_ID: opt,
  MICROSOFT_CLIENT_SECRET: opt,
  MICROSOFT_TENANT: z.string().optional().default('common'),

  STRIPE_SECRET_KEY: opt,
  STRIPE_WEBHOOK_SECRET: opt,
  STRIPE_PRICE_PRO_MONTH_USD: opt,
  STRIPE_PRICE_PRO_YEAR_USD: opt,
  STRIPE_PRICE_TEAM_MONTH_USD: opt,
  STRIPE_PRICE_TEAM_YEAR_USD: opt,
  STRIPE_PRICE_PRO_MONTH_CNY: opt,
  STRIPE_PRICE_PRO_YEAR_CNY: opt,
  STRIPE_PRICE_TEAM_MONTH_CNY: opt,
  STRIPE_PRICE_TEAM_YEAR_CNY: opt,
  STRIPE_TAX: bool(false),

  WECHATPAY_MCH_ID: opt,
  WECHATPAY_APP_ID: opt,
  WECHATPAY_API_V3_KEY: opt,
  WECHATPAY_MCH_SERIAL_NO: opt,
  WECHATPAY_MCH_PRIVATE_KEY: pem,
  WECHATPAY_PLATFORM_CERT: pem,
  WECHATPAY_PLATFORM_CERT_SERIAL: opt,
  WECHATPAY_BASE_URL: z.string().optional().default('https://api.mch.weixin.qq.com'),

  SLACK_CLIENT_ID: opt,
  SLACK_CLIENT_SECRET: opt,

  SELF_HOSTED: bool(false),
  SELF_HOSTED_SEATS: int(100_000),
  FREE_TEAM_SEATS: int(2),
  MAX_PROJECT_MB: int(50),
  ALLOW_INSECURE_WEBHOOKS: bool(false),
  ORDER_TTL_MINUTES: int(30),
  JOBS_ENABLED: bool(true),
  RATE_LIMIT_ENABLED: bool(true),
  INVOICE_ISSUER: z.string().optional().default('Prototyle'),
  INVOICE_ISSUER_DETAILS: opt,
});

export type Env = z.infer<typeof EnvSchema>;

export interface Config {
  env: string;
  production: boolean;
  host: string;
  port: number;
  logLevel: string;
  databaseUrl: string;
  databasePoolMax: number;
  databaseSsl: boolean;
  publicApiUrl: string;
  publicAppUrl: string;
  corsOrigins: string[];
  desktopScheme: string;
  trustProxy: boolean;
  bodyLimit: number;
  jwtSecret: Uint8Array;
  encryptionKey: Buffer;
  accessTokenTtl: number;
  refreshTokenTtlDays: number;
  passwordLogin: boolean;
  requireEmailVerification: boolean;
  mail: { from: string; sales?: string; smtp?: { host: string; port: number; secure: boolean; user?: string; pass?: string } };
  oauth: {
    google?: { clientId: string; clientSecret: string };
    apple?: { clientId: string; teamId: string; keyId: string; privateKey: string };
    wechat?: { appId: string; appSecret: string };
    alipay?: { appId: string; privateKey: string; alipayPublicKey: string; gateway: string };
    facebook?: { appId: string; appSecret: string };
    github?: { clientId: string; clientSecret: string };
    microsoft?: { clientId: string; clientSecret: string; tenant: string };
  };
  stripe?: { secretKey: string; webhookSecret?: string; prices: Record<string, string | undefined>; automaticTax: boolean };
  wechatpay?: { mchId: string; appId: string; apiV3Key: string; serialNo: string; privateKey: string; platformCert: string; platformCertSerial?: string; baseUrl: string };
  alipay?: { appId: string; privateKey: string; alipayPublicKey: string; gateway: string };
  slack?: { clientId: string; clientSecret: string };
  selfHosted: boolean;
  selfHostedSeats: number;
  freeTeamSeats: number;
  maxProjectBytes: number;
  allowInsecureWebhooks: boolean;
  orderTtlMinutes: number;
  jobsEnabled: boolean;
  rateLimitEnabled: boolean;
  invoiceIssuer: { name: string; details?: string };
  warnings: string[];
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const e = EnvSchema.parse(env);
  const production = e.NODE_ENV === 'production';
  const warnings: string[] = [];

  let jwtSecret = e.JWT_SECRET;
  if (!jwtSecret) {
    if (production) throw new Error('JWT_SECRET must be set in production');
    jwtSecret = randomBytes(32).toString('hex');
    warnings.push('JWT_SECRET is not set: using a random secret, sessions end when the server restarts.');
  } else if (jwtSecret.length < 32) {
    if (production) throw new Error('JWT_SECRET must be at least 32 characters');
    warnings.push('JWT_SECRET is shorter than 32 characters.');
  }

  let encryptionKey: Buffer;
  if (e.ENCRYPTION_KEY) {
    encryptionKey = decodeKey(e.ENCRYPTION_KEY);
  } else {
    if (production) throw new Error('ENCRYPTION_KEY must be set in production (32 bytes, base64 or hex)');
    encryptionKey = createHash('sha256').update(`prototyle-enc:${jwtSecret}`).digest();
    warnings.push('ENCRYPTION_KEY is not set: deriving one from JWT_SECRET.');
  }

  const all = <T extends Record<string, string | undefined>>(o: T): { [K in keyof T]: string } | undefined =>
    Object.values(o).every((v) => typeof v === 'string' && v.length > 0) ? (o as { [K in keyof T]: string }) : undefined;

  const google = all({ clientId: e.GOOGLE_CLIENT_ID, clientSecret: e.GOOGLE_CLIENT_SECRET });
  const apple = all({ clientId: e.APPLE_CLIENT_ID, teamId: e.APPLE_TEAM_ID, keyId: e.APPLE_KEY_ID, privateKey: e.APPLE_PRIVATE_KEY });
  const wechat = all({ appId: e.WECHAT_APP_ID, appSecret: e.WECHAT_APP_SECRET });
  const alipayLogin = all({ appId: e.ALIPAY_APP_ID, privateKey: e.ALIPAY_PRIVATE_KEY, alipayPublicKey: e.ALIPAY_PUBLIC_KEY });
  const facebook = all({ appId: e.FACEBOOK_APP_ID, appSecret: e.FACEBOOK_APP_SECRET });
  const github = all({ clientId: e.GITHUB_CLIENT_ID, clientSecret: e.GITHUB_CLIENT_SECRET });
  const microsoft = all({ clientId: e.MICROSOFT_CLIENT_ID, clientSecret: e.MICROSOFT_CLIENT_SECRET });
  const alipayPay = all({
    appId: e.ALIPAY_PAY_APP_ID ?? e.ALIPAY_APP_ID,
    privateKey: e.ALIPAY_PAY_PRIVATE_KEY ?? e.ALIPAY_PRIVATE_KEY,
    alipayPublicKey: e.ALIPAY_PAY_PUBLIC_KEY ?? e.ALIPAY_PUBLIC_KEY,
  });
  const wechatpay = all({
    mchId: e.WECHATPAY_MCH_ID,
    appId: e.WECHATPAY_APP_ID ?? e.WECHAT_APP_ID,
    apiV3Key: e.WECHATPAY_API_V3_KEY,
    serialNo: e.WECHATPAY_MCH_SERIAL_NO,
    privateKey: e.WECHATPAY_MCH_PRIVATE_KEY,
    platformCert: e.WECHATPAY_PLATFORM_CERT,
  });
  const slack = all({ clientId: e.SLACK_CLIENT_ID, clientSecret: e.SLACK_CLIENT_SECRET });

  const smtp = e.SMTP_HOST ? { host: e.SMTP_HOST, port: e.SMTP_PORT, secure: e.SMTP_SECURE, user: e.SMTP_USER, pass: e.SMTP_PASS } : undefined;
  if (!smtp) warnings.push('SMTP is not configured: emails are written to the log instead of being sent.');

  return {
    env: e.NODE_ENV,
    production,
    host: e.HOST,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    databaseUrl: e.DATABASE_URL,
    databasePoolMax: e.DATABASE_POOL_MAX,
    databaseSsl: e.DATABASE_SSL,
    publicApiUrl: e.PUBLIC_API_URL.replace(/\/$/, ''),
    publicAppUrl: e.PUBLIC_APP_URL.replace(/\/$/, ''),
    corsOrigins: e.CORS_ORIGINS,
    desktopScheme: e.DESKTOP_SCHEME,
    trustProxy: e.TRUST_PROXY,
    bodyLimit: e.BODY_LIMIT_MB * 1024 * 1024,
    jwtSecret: new TextEncoder().encode(jwtSecret),
    encryptionKey,
    accessTokenTtl: e.ACCESS_TOKEN_TTL,
    refreshTokenTtlDays: e.REFRESH_TOKEN_TTL_DAYS,
    passwordLogin: e.PASSWORD_LOGIN,
    requireEmailVerification: e.REQUIRE_EMAIL_VERIFICATION,
    mail: { from: e.MAIL_FROM, sales: e.MAIL_SALES, smtp },
    oauth: {
      google,
      apple,
      wechat,
      alipay: alipayLogin ? { ...alipayLogin, gateway: e.ALIPAY_GATEWAY } : undefined,
      facebook,
      github,
      microsoft: microsoft ? { ...microsoft, tenant: e.MICROSOFT_TENANT } : undefined,
    },
    stripe: e.STRIPE_SECRET_KEY
      ? {
          secretKey: e.STRIPE_SECRET_KEY,
          webhookSecret: e.STRIPE_WEBHOOK_SECRET,
          automaticTax: e.STRIPE_TAX,
          prices: {
            'pro.month.usd': e.STRIPE_PRICE_PRO_MONTH_USD,
            'pro.year.usd': e.STRIPE_PRICE_PRO_YEAR_USD,
            'team.month.usd': e.STRIPE_PRICE_TEAM_MONTH_USD,
            'team.year.usd': e.STRIPE_PRICE_TEAM_YEAR_USD,
            'pro.month.cny': e.STRIPE_PRICE_PRO_MONTH_CNY,
            'pro.year.cny': e.STRIPE_PRICE_PRO_YEAR_CNY,
            'team.month.cny': e.STRIPE_PRICE_TEAM_MONTH_CNY,
            'team.year.cny': e.STRIPE_PRICE_TEAM_YEAR_CNY,
          },
        }
      : undefined,
    wechatpay: wechatpay ? { ...wechatpay, platformCertSerial: e.WECHATPAY_PLATFORM_CERT_SERIAL, baseUrl: e.WECHATPAY_BASE_URL.replace(/\/$/, '') } : undefined,
    alipay: alipayPay ? { ...alipayPay, gateway: e.ALIPAY_GATEWAY } : undefined,
    slack,
    selfHosted: e.SELF_HOSTED,
    selfHostedSeats: e.SELF_HOSTED_SEATS,
    freeTeamSeats: e.FREE_TEAM_SEATS,
    maxProjectBytes: e.MAX_PROJECT_MB * 1024 * 1024,
    allowInsecureWebhooks: e.ALLOW_INSECURE_WEBHOOKS,
    orderTtlMinutes: e.ORDER_TTL_MINUTES,
    jobsEnabled: e.JOBS_ENABLED,
    rateLimitEnabled: e.RATE_LIMIT_ENABLED,
    invoiceIssuer: { name: e.INVOICE_ISSUER, details: e.INVOICE_ISSUER_DETAILS?.replace(/\\n/g, '\n') },
    warnings,
  };
}

function decodeKey(v: string): Buffer {
  const hex = /^[0-9a-fA-F]{64}$/.test(v) ? Buffer.from(v, 'hex') : null;
  const buf = hex ?? Buffer.from(v, 'base64');
  if (buf.length !== 32) throw new Error('ENCRYPTION_KEY must decode to exactly 32 bytes (64 hex characters or 44 base64 characters)');
  return buf;
}

export function enabledOAuthProviders(config: Config): OAuthProvider[] {
  return (Object.keys(config.oauth) as OAuthProvider[]).filter((k) => !!config.oauth[k]);
}

export function enabledPaymentProviders(config: Config): PaymentProvider[] {
  if (config.selfHosted) return [];
  const out: PaymentProvider[] = [];
  if (config.stripe) out.push('stripe');
  if (config.wechatpay) out.push('wechatpay');
  if (config.alipay) out.push('alipay');
  return out;
}
