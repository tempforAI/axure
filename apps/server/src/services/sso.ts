import { SAML, type Profile } from '@node-saml/node-saml';
import { planHas, type Role, type SsoConfig } from '@prototyle/api';
import { z } from 'zod';
import type { Ctx, ReqMeta } from '../context';
import { decrypt, encrypt, pkcePair, randomToken } from '../lib/crypto';
import { badRequest, conflict, notFound } from '../lib/errors';
import { discover, verifyIdToken } from '../oauth/oidc';
import { OAuthError, formBody, readJson } from '../oauth/types';
import type { Services } from './index';
import { usesSeat } from './workspaces';

interface SsoRow {
  workspace_id: string;
  enabled: boolean;
  type: 'oidc' | 'saml';
  domains: string[];
  enforce: boolean;
  oidc: { issuer: string; clientId: string; clientSecretEnc?: string; scopes?: string } | null;
  saml: { entryPoint: string; issuer: string; idpCert: string; signatureAlgorithm?: 'sha256' | 'sha512' } | null;
  default_role: Role;
}

/** Consumer mail domains that can never be claimed for SSO. */
const PUBLIC_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'yahoo.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com',
  'gmx.com', 'mail.com', 'yandex.com', 'qq.com', 'foxmail.com', '163.com', '126.com', 'yeah.net', 'sina.com', 'sina.cn', 'sohu.com', 'aliyun.com', '139.com', '189.cn',
]);

export const SsoConfigSchema = z.object({
  enabled: z.boolean(),
  type: z.enum(['oidc', 'saml']),
  domains: z.array(z.string().trim().toLowerCase().regex(/^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, 'invalid domain')).max(50),
  enforce: z.boolean(),
  oidc: z.object({ issuer: z.string().url(), clientId: z.string().min(1).max(500), clientSecret: z.string().max(2000).optional(), scopes: z.string().max(500).optional() }).optional(),
  saml: z
    .object({ entryPoint: z.string().url(), issuer: z.string().min(1).max(500), idpCert: z.string().min(20).max(20_000), signatureAlgorithm: z.enum(['sha256', 'sha512']).optional() })
    .optional(),
  serviceProvider: z.unknown().optional(),
  defaultRole: z.enum(['admin', 'editor', 'commenter', 'viewer']),
});

export class SsoService {
  constructor(
    private ctx: Ctx,
    private svc: Services,
  ) {}

  serviceProvider(workspaceId: string): NonNullable<SsoConfig['serviceProvider']> {
    const api = `${this.ctx.config.publicApiUrl}/api/v1/auth/sso`;
    return {
      acsUrl: `${api}/saml/${workspaceId}/acs`,
      entityId: `${api}/saml/${workspaceId}/metadata`,
      metadataUrl: `${api}/saml/${workspaceId}/metadata`,
      oidcRedirectUri: `${api}/oidc/callback`,
    };
  }

  private async row(workspaceId: string): Promise<SsoRow | null> {
    return this.ctx.db.one<SsoRow>('SELECT * FROM sso_configs WHERE workspace_id = $1', [workspaceId]);
  }

  private toConfig(workspaceId: string, r: SsoRow | null): SsoConfig {
    if (!r) return { enabled: false, type: 'oidc', domains: [], enforce: false, defaultRole: 'editor', serviceProvider: this.serviceProvider(workspaceId) };
    return {
      enabled: r.enabled,
      type: r.type,
      domains: r.domains,
      enforce: r.enforce,
      oidc: r.oidc ? { issuer: r.oidc.issuer, clientId: r.oidc.clientId, scopes: r.oidc.scopes } : undefined,
      saml: r.saml ?? undefined,
      serviceProvider: this.serviceProvider(workspaceId),
      defaultRole: r.default_role,
    };
  }

  async get(workspaceId: string, userId: string): Promise<SsoConfig> {
    await this.svc.workspaces.requireRole(workspaceId, userId, 'admin');
    return this.toConfig(workspaceId, await this.row(workspaceId));
  }

  async update(workspaceId: string, userId: string, input: z.infer<typeof SsoConfigSchema>, meta: ReqMeta): Promise<SsoConfig> {
    const { ws } = await this.svc.workspaces.requireRole(workspaceId, userId, 'admin');
    await this.svc.entitlements.require(workspaceId, 'sso', 'single sign-on');
    if (ws.kind !== 'team') throw badRequest('SSO is available for team workspaces.');
    const prev = await this.row(workspaceId);
    const domains = [...new Set(input.domains)];
    if (input.enabled && !domains.length) throw badRequest('Add at least one email domain.', 'sso_domains_required');
    for (const d of domains) {
      if (PUBLIC_DOMAINS.has(d)) throw badRequest(`${d} is a public email domain and cannot be used for SSO.`, 'sso_public_domain');
      const other = await this.ctx.db.one<{ workspace_id: string }>('SELECT workspace_id FROM sso_configs WHERE $1 = ANY(domains) AND workspace_id <> $2', [d, workspaceId]);
      if (other) throw conflict(`${d} is already used by another workspace.`, 'sso_domain_taken');
    }
    // A domain can only be claimed by someone who controls a verified mailbox on it.
    const newDomains = domains.filter((d) => !prev?.domains.includes(d));
    if (newDomains.length && !this.ctx.config.selfHosted) {
      const admins = await this.ctx.db.query<{ email: string }>(
        `SELECT u.email FROM workspace_members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = $1 AND m.role IN ('owner','admin') AND u.email_verified AND u.email IS NOT NULL`,
        [workspaceId],
      );
      const owned = new Set(admins.map((a) => a.email.split('@')[1]));
      const unproven = newDomains.filter((d) => !owned.has(d));
      if (unproven.length) throw badRequest(`An owner or admin needs a verified email address at ${unproven.join(', ')} to add it.`, 'sso_domain_unverified', { domains: unproven });
    }
    if (input.type === 'oidc') {
      if (!input.oidc) throw badRequest('OIDC settings are required.');
      if (!input.oidc.clientSecret && !prev?.oidc?.clientSecretEnc) throw badRequest('The OIDC client secret is required.');
    }
    if (input.type === 'saml' && !input.saml) throw badRequest('SAML settings are required.');
    const oidc = input.oidc
      ? {
          issuer: input.oidc.issuer.replace(/\/$/, ''),
          clientId: input.oidc.clientId,
          scopes: input.oidc.scopes,
          clientSecretEnc: input.oidc.clientSecret ? encrypt(this.ctx.config.encryptionKey, input.oidc.clientSecret) : prev?.oidc?.clientSecretEnc,
        }
      : null;
    const saml = input.saml ? { ...input.saml, idpCert: normalizeCert(input.saml.idpCert) } : null;
    await this.ctx.db.exec(
      `INSERT INTO sso_configs (workspace_id, enabled, type, domains, enforce, oidc, saml, default_role) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (workspace_id) DO UPDATE SET enabled = $2, type = $3, domains = $4, enforce = $5, oidc = $6, saml = $7, default_role = $8, updated_at = now()`,
      [workspaceId, input.enabled, input.type, domains, input.enforce, oidc ? JSON.stringify(oidc) : null, saml ? JSON.stringify(saml) : null, input.defaultRole],
    );
    await this.svc.audit.log({
      workspaceId,
      actorId: userId,
      action: 'sso.update',
      targetType: 'workspace',
      targetId: workspaceId,
      metadata: { enabled: input.enabled, type: input.type, domains, enforce: input.enforce, defaultRole: input.defaultRole },
      meta,
    });
    return this.toConfig(workspaceId, await this.row(workspaceId));
  }

  /** The enabled SSO configuration for an email's domain, if its workspace plan includes SSO. */
  async lookupByEmail(email: string): Promise<{ workspaceId: string; workspaceSlug: string; enforce: boolean } | null> {
    const domain = email.trim().toLowerCase().split('@')[1];
    if (!domain) return null;
    const r = await this.ctx.db.one<{ workspace_id: string; slug: string; enforce: boolean }>(
      `SELECT s.workspace_id, w.slug, s.enforce FROM sso_configs s JOIN workspaces w ON w.id = s.workspace_id WHERE s.enabled AND $1 = ANY(s.domains)`,
      [domain],
    );
    if (!r) return null;
    if (!planHas((await this.svc.entitlements.get(r.workspace_id)).plan, 'sso')) return null;
    return { workspaceId: r.workspace_id, workspaceSlug: r.slug, enforce: r.enforce };
  }

  /** Resolve `q` (an email or a workspace slug) to an enabled configuration. */
  async resolve(q: string): Promise<{ row: SsoRow; loginHint?: string } | null> {
    let workspaceId: string | null = null;
    let loginHint: string | undefined;
    if (q.includes('@')) {
      const hit = await this.lookupByEmail(q);
      workspaceId = hit?.workspaceId ?? null;
      loginHint = q.trim();
    } else {
      const ws = await this.ctx.db.one<{ id: string }>('SELECT id FROM workspaces WHERE slug = $1', [q.trim().toLowerCase()]);
      workspaceId = ws?.id ?? null;
      if (workspaceId && !planHas((await this.svc.entitlements.get(workspaceId)).plan, 'sso')) workspaceId = null;
    }
    if (!workspaceId) return null;
    const row = await this.row(workspaceId);
    return row?.enabled ? { row, loginHint } : null;
  }

  // ------------------------------------------------------------ OIDC

  async oidcAuthorizeUrl(row: SsoRow, state: string, pkceChallenge: string, nonce: string, loginHint?: string): Promise<string> {
    if (!row.oidc) throw notFound('SSO configuration');
    const doc = await discover(this.ctx.fetch, row.oidc.issuer);
    const u = new URL(doc.authorization_endpoint);
    u.searchParams.set('client_id', row.oidc.clientId);
    u.searchParams.set('response_type', 'code');
    u.searchParams.set('redirect_uri', this.serviceProvider(row.workspace_id).oidcRedirectUri);
    u.searchParams.set('scope', row.oidc.scopes || 'openid email profile');
    u.searchParams.set('state', state);
    u.searchParams.set('nonce', nonce);
    u.searchParams.set('code_challenge', pkceChallenge);
    u.searchParams.set('code_challenge_method', 'S256');
    if (loginHint) u.searchParams.set('login_hint', loginHint);
    return u.toString();
  }

  newPkce() {
    return { ...pkcePair(), nonce: randomToken(16) };
  }

  async oidcCallback(workspaceId: string, code: string, verifier: string, nonce: string): Promise<{ subject: string; email: string; name: string | null }> {
    const row = await this.row(workspaceId);
    if (!row?.enabled || !row.oidc?.clientSecretEnc) throw new OAuthError('sso_disabled', 'SSO is not enabled for this workspace.');
    const doc = await discover(this.ctx.fetch, row.oidc.issuer);
    const tok = await readJson<{ id_token?: string }>(
      await this.ctx.fetch(doc.token_endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: formBody({
          grant_type: 'authorization_code',
          code,
          redirect_uri: this.serviceProvider(workspaceId).oidcRedirectUri,
          client_id: row.oidc.clientId,
          client_secret: decrypt(this.ctx.config.encryptionKey, row.oidc.clientSecretEnc),
          code_verifier: verifier,
        }),
      }),
      'SSO token exchange',
    );
    if (!tok.id_token) throw new OAuthError('provider_error', 'The identity provider did not return an id_token.');
    const claims = await verifyIdToken(this.ctx.fetch, tok.id_token, { jwksUri: doc.jwks_uri, audience: row.oidc.clientId, issuer: doc.issuer, nonce });
    const email = typeof claims.email === 'string' ? claims.email : typeof claims.preferred_username === 'string' && claims.preferred_username.includes('@') ? claims.preferred_username : null;
    if (!email) throw new OAuthError('sso_no_email', 'The identity provider did not return an email address.');
    return { subject: String(claims.sub), email, name: typeof claims.name === 'string' ? claims.name : null };
  }

  // ------------------------------------------------------------ SAML

  saml(row: SsoRow): SAML {
    if (!row.saml) throw notFound('SAML configuration');
    const sp = this.serviceProvider(row.workspace_id);
    return new SAML({
      callbackUrl: sp.acsUrl,
      entryPoint: row.saml.entryPoint,
      issuer: sp.entityId,
      idpIssuer: row.saml.issuer,
      idpCert: row.saml.idpCert,
      audience: sp.entityId,
      wantAssertionsSigned: true,
      wantAuthnResponseSigned: false,
      signatureAlgorithm: row.saml.signatureAlgorithm ?? 'sha256',
      identifierFormat: 'urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress',
      acceptedClockSkewMs: 120_000,
      disableRequestedAuthnContext: true,
    });
  }

  async samlRow(workspaceId: string): Promise<SsoRow> {
    const row = await this.row(workspaceId);
    if (!row?.enabled || row.type !== 'saml' || !row.saml) throw notFound('SAML configuration');
    return row;
  }

  /** SP metadata; available before the IdP is configured so admins can register Prototyle first. */
  async samlMetadata(workspaceId: string): Promise<string> {
    if (!(await this.svc.workspaces.row(workspaceId))) throw notFound('Workspace');
    const row = await this.row(workspaceId);
    const placeholder: SsoRow = {
      workspace_id: workspaceId,
      enabled: false,
      type: 'saml',
      domains: [],
      enforce: false,
      oidc: null,
      saml: { entryPoint: 'https://idp.invalid/sso', issuer: 'unconfigured', idpCert: 'MIIBunconfigured' },
      default_role: 'editor',
    };
    return this.saml(row?.saml ? row : placeholder).generateServiceProviderMetadata(null, null);
  }

  async samlProfile(workspaceId: string, body: Record<string, string>): Promise<{ subject: string; email: string; name: string | null }> {
    const row = await this.samlRow(workspaceId);
    const { profile } = await this.saml(row).validatePostResponseAsync(body);
    if (!profile) throw new OAuthError('sso_invalid', 'The SAML response did not contain a user.');
    const email = samlEmail(profile);
    if (!email) throw new OAuthError('sso_no_email', 'The SAML assertion did not contain an email address.');
    const first = attr(profile, 'firstName', 'givenName', 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname');
    const last = attr(profile, 'lastName', 'surname', 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/surname');
    const name = attr(profile, 'displayName', 'name', 'http://schemas.microsoft.com/identity/claims/displayname') ?? ([first, last].filter(Boolean).join(' ') || null);
    return { subject: profile.nameID, email, name };
  }

  // ------------------------------------------------------------ provisioning

  /** Sign-in result of an SSO assertion: links or creates the user and adds them to the workspace. */
  async provision(workspaceId: string, p: { subject: string; email: string; name: string | null }, meta: ReqMeta): Promise<string> {
    const row = await this.row(workspaceId);
    if (!row) throw new OAuthError('sso_disabled', 'SSO is not configured.');
    const domain = p.email.toLowerCase().split('@')[1] ?? '';
    if (!row.domains.includes(domain)) throw new OAuthError('sso_domain_mismatch', `${p.email} is not in a domain managed by this workspace.`);
    const { user, created } = await this.svc.auth.resolveExternal({
      provider: 'sso',
      providerUserId: `${workspaceId}:${p.subject}`,
      email: p.email,
      emailVerified: true,
      name: p.name,
      avatarUrl: null,
      data: { workspaceId },
    });
    const existing = await this.svc.workspaces.role(workspaceId, user.id);
    if (!existing) {
      let role: Role = row.default_role;
      if (usesSeat(role)) {
        try {
          await this.svc.workspaces.assertSeatAvailable(workspaceId);
        } catch {
          role = 'viewer';
        }
      }
      await this.ctx.db.exec('INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [workspaceId, user.id, role]);
      await this.svc.audit.log({ workspaceId, actorId: user.id, action: 'sso.jit_provision', targetType: 'user', targetId: user.id, metadata: { email: p.email, role, created }, meta });
    }
    return user.id;
  }
}

function normalizeCert(c: string): string {
  return c
    .replace(/-----(BEGIN|END) CERTIFICATE-----/g, '')
    .replace(/\s+/g, '')
    .trim();
}

function attr(profile: Profile, ...keys: string[]): string | null {
  for (const k of keys) {
    const v = (profile as Record<string, unknown>)[k];
    if (typeof v === 'string' && v) return v;
    if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
  }
  return null;
}

function samlEmail(profile: Profile): string | null {
  const v = attr(profile, 'email', 'mail', 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress', 'urn:oid:0.9.2342.19200300.100.1.3') ?? (profile.nameID?.includes('@') ? profile.nameID : null);
  return v ? v.trim().toLowerCase() : null;
}
