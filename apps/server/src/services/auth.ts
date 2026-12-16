import type { AuthResponse, AuthTokens, RegisterRequest, Session } from '@prototyle/api';
import type { Ctx, ReqMeta } from '../context';
import type { Queryable } from '../db/db';
import { hashPassword, newId, randomToken, sha256, verifyPassword } from '../lib/crypto';
import { badRequest, conflict, forbidden, HttpError, notFound, unauthorized } from '../lib/errors';
import { signAccessToken, verifyAccessToken, type AccessClaims } from '../lib/jwt';
import { mailLayout } from '../lib/mailer';
import { addDays, addMs, HOUR, isoNN, MINUTE } from '../lib/time';
import type { Services } from './index';
import { normalizeEmail, type UserRow } from './users';

export const MIN_PASSWORD = 8;

export interface ExternalProfile {
  provider: string;
  providerUserId: string;
  unionId?: string | null;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  avatarUrl: string | null;
  data?: Record<string, unknown>;
}

export function validatePassword(pw: string): void {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) throw badRequest(`Passwords need at least ${MIN_PASSWORD} characters.`, 'weak_password');
  if (pw.length > 256) throw badRequest('Password is too long.', 'weak_password');
}

export class AuthService {
  constructor(
    private ctx: Ctx,
    private svc: Services,
  ) {}

  // ------------------------------------------------------------ tokens & sessions

  async createSession(userId: string, method: string, meta: ReqMeta, q: Queryable = this.ctx.db): Promise<AuthTokens> {
    const now = this.ctx.now();
    const sessionId = newId();
    await q.exec(`INSERT INTO sessions (id, user_id, user_agent, ip, method, expires_at) VALUES ($1, $2, $3, $4, $5, $6)`, [
      sessionId,
      userId,
      meta.userAgent.slice(0, 500),
      meta.ip,
      method,
      addDays(now, this.ctx.config.refreshTokenTtlDays),
    ]);
    return this.issueTokens(userId, sessionId, q);
  }

  private async issueTokens(userId: string, sessionId: string, q: Queryable): Promise<AuthTokens> {
    const refreshToken = `${sessionId}.${randomToken(32)}`;
    await q.exec(`INSERT INTO refresh_tokens (id, session_id, token_hash, expires_at) VALUES ($1, $2, $3, $4)`, [
      newId(),
      sessionId,
      sha256(refreshToken),
      addDays(this.ctx.now(), this.ctx.config.refreshTokenTtlDays),
    ]);
    const accessToken = await signAccessToken(this.ctx.config, { userId, sessionId }, this.ctx.now());
    return { accessToken, refreshToken, expiresIn: this.ctx.config.accessTokenTtl };
  }

  async authResponse(userId: string, tokens: AuthTokens): Promise<AuthResponse> {
    const user = await this.svc.users.getUser(userId);
    if (!user) throw unauthorized();
    return { ...tokens, user };
  }

  /**
   * Rotate a refresh token. Presenting a token that was already rotated means it leaked:
   * the whole session (token family) is revoked.
   */
  async refresh(refreshToken: string, meta: ReqMeta): Promise<AuthTokens> {
    if (typeof refreshToken !== 'string' || refreshToken.length > 200) throw unauthorized('Invalid refresh token.', 'invalid_refresh_token');
    const res = await this.ctx.db.tx(async (tx) => {
      const row = await tx.one<{ id: string; session_id: string; used_at: Date | null; expires_at: Date; user_id: string; revoked_at: Date | null; s_expires: Date }>(
        `SELECT t.id, t.session_id, t.used_at, t.expires_at, s.user_id, s.revoked_at, s.expires_at AS s_expires
         FROM refresh_tokens t JOIN sessions s ON s.id = t.session_id WHERE t.token_hash = $1 FOR UPDATE OF t, s`,
        [sha256(refreshToken)],
      );
      if (!row) return { error: 'invalid' as const };
      const now = this.ctx.now();
      if (row.revoked_at) return { error: 'revoked' as const };
      if (row.used_at) {
        await tx.exec(`UPDATE sessions SET revoked_at = now(), revoke_reason = 'refresh_token_reuse' WHERE id = $1`, [row.session_id]);
        return { error: 'reuse' as const, userId: row.user_id, sessionId: row.session_id };
      }
      if (row.expires_at < now || row.s_expires < now) return { error: 'expired' as const };
      await tx.exec(`UPDATE refresh_tokens SET used_at = now() WHERE id = $1`, [row.id]);
      await tx.exec(`UPDATE sessions SET last_used_at = now(), ip = $2, user_agent = $3 WHERE id = $1`, [row.session_id, meta.ip, meta.userAgent.slice(0, 500)]);
      return { tokens: await this.issueTokens(row.user_id, row.session_id, tx) };
    });
    if ('tokens' in res && res.tokens) return res.tokens;
    if (res.error === 'reuse') {
      this.ctx.log.warn({ userId: res.userId, sessionId: res.sessionId }, 'refresh token reuse detected; session revoked');
      await this.svc.audit.logForUser(res.userId!, 'auth.refresh_reuse', { sessionId: res.sessionId }, meta);
      throw unauthorized('This session was signed out for security reasons. Sign in again.', 'refresh_token_reused');
    }
    throw unauthorized('Your session has ended. Sign in again.', 'invalid_refresh_token');
  }

  async logout(refreshToken: string | undefined, claims: AccessClaims | null): Promise<void> {
    let sessionId = claims?.sessionId ?? null;
    if (!sessionId && refreshToken) {
      const row = await this.ctx.db.one<{ session_id: string }>('SELECT session_id FROM refresh_tokens WHERE token_hash = $1', [sha256(refreshToken)]);
      sessionId = row?.session_id ?? null;
    }
    if (sessionId) await this.ctx.db.exec(`UPDATE sessions SET revoked_at = now(), revoke_reason = 'logout' WHERE id = $1 AND revoked_at IS NULL`, [sessionId]);
  }

  /** Verify an access token and that its session is still active. */
  async authenticate(token: string): Promise<AccessClaims | null> {
    const claims = await verifyAccessToken(this.ctx.config, token);
    if (!claims) return null;
    const s = await this.ctx.db.one<{ ok: boolean }>(`SELECT (revoked_at IS NULL AND expires_at > now()) AS ok FROM sessions WHERE id = $1 AND user_id = $2`, [claims.sessionId, claims.userId]);
    return s?.ok ? claims : null;
  }

  async sessions(userId: string, currentSessionId: string): Promise<Session[]> {
    const rows = await this.ctx.db.query<{ id: string; user_agent: string; ip: string; created_at: Date; last_used_at: Date }>(
      `SELECT id, user_agent, ip, created_at, last_used_at FROM sessions WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now() ORDER BY last_used_at DESC`,
      [userId],
    );
    return rows.map((r) => ({ id: r.id, userAgent: r.user_agent, ip: r.ip, createdAt: isoNN(r.created_at), lastUsedAt: isoNN(r.last_used_at), current: r.id === currentSessionId }));
  }

  async revokeSession(userId: string, sessionId: string, meta: ReqMeta): Promise<void> {
    const n = await this.ctx.db.exec(`UPDATE sessions SET revoked_at = now(), revoke_reason = 'user' WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`, [sessionId, userId]);
    if (!n) throw notFound('Session');
    await this.svc.audit.logForUser(userId, 'auth.session_revoke', { sessionId }, meta);
  }

  // ------------------------------------------------------------ email + password

  async register(req: RegisterRequest, meta: ReqMeta): Promise<AuthResponse> {
    if (!this.ctx.config.passwordLogin) throw forbidden('Email sign-up is disabled on this server.', 'password_login_disabled');
    const email = normalizeEmail(req.email);
    validatePassword(req.password);
    await this.assertPasswordAllowed(email);
    const hash = await hashPassword(req.password);
    const { userId, tokens, verifiedByInvite } = await this.ctx.db.tx(async (tx) => {
      if (await this.svc.users.byEmail(email, tx)) throw conflict('An account with this email already exists. Sign in instead.', 'email_taken');
      const user = await this.svc.users.create(tx, { email, name: req.name, emailVerified: false, locale: req.locale });
      await tx.exec('INSERT INTO password_credentials (user_id, hash) VALUES ($1, $2)', [user.id, hash]);
      let verifiedByInvite = false;
      if (req.inviteToken) {
        try {
          await this.svc.workspaces.acceptInvitation(req.inviteToken, user.id, meta, tx);
          verifiedByInvite = true;
        } catch (err) {
          if (!(err instanceof HttpError)) throw err;
          // Ignore bad invitations at sign-up; the account is still created.
        }
      }
      return { userId: user.id, tokens: await this.createSession(user.id, 'password', meta, tx), verifiedByInvite };
    });
    if (!verifiedByInvite) await this.sendVerification(userId).catch((err) => this.ctx.log.error({ err }, 'verification mail failed'));
    await this.svc.audit.logForUser(userId, 'auth.register', { method: 'password' }, meta);
    return this.authResponse(userId, tokens);
  }

  async login(emailRaw: string, password: string, meta: ReqMeta): Promise<AuthResponse> {
    if (!this.ctx.config.passwordLogin) throw forbidden('Password sign-in is disabled on this server.', 'password_login_disabled');
    const email = normalizeEmail(emailRaw);
    await this.assertPasswordAllowed(email);
    const row = await this.ctx.db.one<{ id: string; hash: string | null }>(`SELECT u.id, p.hash FROM users u LEFT JOIN password_credentials p ON p.user_id = u.id WHERE u.email = $1`, [email]);
    // Always spend the hashing time so response timing does not reveal which emails exist.
    const ok = row?.hash ? await verifyPassword(password, row.hash) : (await verifyPassword(password, DUMMY_HASH), false);
    if (!row || !ok) {
      if (row) await this.svc.audit.logForUser(row.id, 'auth.login_failed', { method: 'password' }, meta);
      throw unauthorized('Email or password is incorrect.', 'invalid_credentials');
    }
    if (this.ctx.config.requireEmailVerification) {
      const u = await this.svc.users.get(row.id);
      if (!u?.email_verified) throw forbidden('Verify your email address before signing in.', 'email_not_verified');
    }
    const tokens = await this.createSession(row.id, 'password', meta);
    await this.svc.audit.logForUser(row.id, 'auth.login', { method: 'password' }, meta);
    return this.authResponse(row.id, tokens);
  }

  /** Domains routed to an enforced SSO cannot use passwords. */
  async assertPasswordAllowed(email: string): Promise<void> {
    const sso = await this.svc.sso.lookupByEmail(email);
    if (sso?.enforce) throw forbidden('Your organisation requires single sign-on. Continue with SSO.', 'sso_required', { workspaceSlug: sso.workspaceSlug });
  }

  async changePassword(userId: string, current: string | null, next: string, meta: ReqMeta, keepSessionId: string): Promise<void> {
    validatePassword(next);
    const cred = await this.ctx.db.one<{ hash: string }>('SELECT hash FROM password_credentials WHERE user_id = $1', [userId]);
    if (cred) {
      if (!current || !(await verifyPassword(current, cred.hash))) throw forbidden('Current password is incorrect.', 'invalid_credentials');
    } else {
      const user = await this.svc.users.get(userId);
      if (user?.email) await this.assertPasswordAllowed(user.email);
    }
    const hash = await hashPassword(next);
    await this.ctx.db.exec(`INSERT INTO password_credentials (user_id, hash) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET hash = $2, updated_at = now()`, [userId, hash]);
    await this.ctx.db.exec(`UPDATE sessions SET revoked_at = now(), revoke_reason = 'password_change' WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`, [userId, keepSessionId]);
    await this.svc.audit.logForUser(userId, cred ? 'auth.password_change' : 'auth.password_set', {}, meta);
  }

  async sendVerification(userId: string): Promise<void> {
    const user = await this.svc.users.get(userId);
    if (!user?.email || user.email_verified) return;
    const token = await this.createEmailToken(userId, 'verify', user.email, 48 * HOUR);
    const url = `${this.ctx.config.publicAppUrl}/#/verify-email/${encodeURIComponent(token)}`;
    const mail = mailLayout({
      title: 'Verify your email / 验证你的邮箱',
      lines: [`Hi ${user.name}, confirm that ${user.email} is your email address.`, `你好，${user.name}，请确认 ${user.email} 是你的邮箱地址。`],
      action: { label: 'Verify email / 验证邮箱', url },
    });
    await this.svc.mail.send({ to: user.email, subject: 'Verify your Prototyle email', ...mail });
  }

  async verifyEmail(token: string): Promise<void> {
    const row = await this.consumeEmailToken(token, 'verify');
    await this.ctx.db.exec(`UPDATE users SET email_verified = true, updated_at = now() WHERE id = $1 AND email = $2`, [row.user_id, row.email]);
  }

  async forgotPassword(emailRaw: string): Promise<void> {
    const user = await this.svc.users.byEmail(emailRaw);
    // Same response whether or not the account exists.
    if (!user?.email) return;
    const sso = await this.svc.sso.lookupByEmail(user.email);
    if (sso?.enforce) return;
    const token = await this.createEmailToken(user.id, 'reset', user.email, HOUR);
    const url = `${this.ctx.config.publicAppUrl}/#/reset-password/${encodeURIComponent(token)}`;
    const mail = mailLayout({
      title: 'Reset your password / 重置密码',
      lines: ['Someone asked to reset the password of your Prototyle account. The link is valid for one hour.', '有人请求重置你的 Prototyle 账户密码，链接一小时内有效。如果不是你本人操作，请忽略此邮件。'],
      action: { label: 'Reset password / 重置密码', url },
    });
    await this.svc.mail.send({ to: user.email, subject: 'Reset your Prototyle password', ...mail });
  }

  async resetPassword(token: string, password: string, meta: ReqMeta): Promise<void> {
    validatePassword(password);
    const row = await this.consumeEmailToken(token, 'reset');
    const hash = await hashPassword(password);
    await this.ctx.db.tx(async (tx) => {
      await tx.exec(`INSERT INTO password_credentials (user_id, hash) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET hash = $2, updated_at = now()`, [row.user_id, hash]);
      // The mail proved ownership of the address.
      await tx.exec(`UPDATE users SET email_verified = true WHERE id = $1 AND email = $2`, [row.user_id, row.email]);
      await tx.exec(`UPDATE sessions SET revoked_at = now(), revoke_reason = 'password_reset' WHERE user_id = $1 AND revoked_at IS NULL`, [row.user_id]);
    });
    await this.svc.audit.logForUser(row.user_id, 'auth.password_reset', {}, meta);
  }

  private async createEmailToken(userId: string, kind: 'verify' | 'reset', email: string, ttlMs: number): Promise<string> {
    const token = randomToken(32);
    await this.ctx.db.exec(`UPDATE email_tokens SET used_at = now() WHERE user_id = $1 AND kind = $2 AND used_at IS NULL`, [userId, kind]);
    await this.ctx.db.exec(`INSERT INTO email_tokens (id, user_id, kind, email, token_hash, expires_at) VALUES ($1, $2, $3, $4, $5, $6)`, [newId(), userId, kind, email, sha256(token), addMs(this.ctx.now(), ttlMs)]);
    return token;
  }

  private async consumeEmailToken(token: string, kind: 'verify' | 'reset'): Promise<{ user_id: string; email: string }> {
    const row = await this.ctx.db.one<{ user_id: string; email: string }>(
      `UPDATE email_tokens SET used_at = now() WHERE token_hash = $1 AND kind = $2 AND used_at IS NULL AND expires_at > now() RETURNING user_id, email`,
      [sha256(String(token)), kind],
    );
    if (!row) throw badRequest('This link is invalid or has expired.', 'invalid_token');
    return row;
  }

  // ------------------------------------------------------------ redirect sign-in (OAuth / SSO)

  async issueCode(userId: string, method: string): Promise<string> {
    const code = randomToken(32);
    await this.ctx.db.exec(`INSERT INTO oauth_codes (code_hash, user_id, method, expires_at) VALUES ($1, $2, $3, $4)`, [sha256(code), userId, method, addMs(this.ctx.now(), 5 * MINUTE)]);
    return code;
  }

  async exchangeCode(code: string, meta: ReqMeta): Promise<AuthResponse> {
    const row = await this.ctx.db.one<{ user_id: string; method: string }>(
      `UPDATE oauth_codes SET used_at = now() WHERE code_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING user_id, method`,
      [sha256(String(code))],
    );
    if (!row) throw unauthorized('This sign-in link has expired. Try again.', 'invalid_code');
    const tokens = await this.createSession(row.user_id, row.method, meta);
    await this.svc.audit.logForUser(row.user_id, 'auth.login', { method: row.method }, meta);
    return this.authResponse(row.user_id, tokens);
  }

  /**
   * Find or create the user behind an external identity.
   * - Known identity: that user.
   * - `linkUserId`: attach the identity to that (signed-in) user.
   * - Verified email matching an account: link to it. If the local account's email was never
   *   verified, its password is removed and its sessions revoked (it could belong to an impostor).
   * - Otherwise a new account is created.
   */
  async resolveExternal(p: ExternalProfile, opts: { linkUserId?: string | null; allowEmailLink?: boolean; locale?: string } = {}): Promise<{ user: UserRow; created: boolean; linked: boolean }> {
    return this.ctx.db.tx(async (tx) => {
      const existing = await tx.one<{ user_id: string }>(
        `SELECT user_id FROM user_identities WHERE provider = $1 AND (provider_user_id = $2 OR ($3::text IS NOT NULL AND unionid = $3)) ORDER BY (provider_user_id = $2) DESC LIMIT 1`,
        [p.provider, p.providerUserId, p.unionId ?? null],
      );
      const upsertIdentity = async (userId: string) => {
        await tx.exec(
          `INSERT INTO user_identities (id, user_id, provider, provider_user_id, unionid, email, data) VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (provider, provider_user_id) DO UPDATE SET email = EXCLUDED.email, unionid = COALESCE(EXCLUDED.unionid, user_identities.unionid), data = EXCLUDED.data, updated_at = now()`,
          [newId(), userId, p.provider, p.providerUserId, p.unionId ?? null, p.email, JSON.stringify(p.data ?? {})],
        );
      };

      if (opts.linkUserId) {
        if (existing && existing.user_id !== opts.linkUserId) throw conflict('This account is already linked to another Prototyle user.', 'identity_in_use');
        await upsertIdentity(opts.linkUserId);
        const user = await this.svc.users.get(opts.linkUserId, tx);
        if (!user) throw unauthorized();
        if (!user.email && p.email && p.emailVerified && !(await this.svc.users.byEmail(p.email, tx))) {
          await tx.exec('UPDATE users SET email = $2, email_verified = true WHERE id = $1', [user.id, normalizeEmail(p.email)]);
        }
        return { user: (await this.svc.users.get(opts.linkUserId, tx))!, created: false, linked: true };
      }

      if (existing) {
        await upsertIdentity(existing.user_id);
        return { user: (await this.svc.users.get(existing.user_id, tx))!, created: false, linked: false };
      }

      if (p.email && p.emailVerified && opts.allowEmailLink !== false) {
        const byEmail = await this.svc.users.byEmail(p.email, tx);
        if (byEmail) {
          if (!byEmail.email_verified) {
            await tx.exec('DELETE FROM password_credentials WHERE user_id = $1', [byEmail.id]);
            await tx.exec(`UPDATE sessions SET revoked_at = now(), revoke_reason = 'unverified_takeover_guard' WHERE user_id = $1 AND revoked_at IS NULL`, [byEmail.id]);
            await tx.exec('UPDATE users SET email_verified = true WHERE id = $1', [byEmail.id]);
          }
          await upsertIdentity(byEmail.id);
          return { user: (await this.svc.users.get(byEmail.id, tx))!, created: false, linked: true };
        }
      }

      const emailFree = p.email && p.emailVerified ? !(await this.svc.users.byEmail(p.email, tx)) : false;
      const user = await this.svc.users.create(tx, {
        email: emailFree ? p.email : null,
        name: p.name ?? (p.email ? p.email.split('@')[0]! : 'User'),
        emailVerified: emailFree,
        avatarUrl: p.avatarUrl,
        locale: opts.locale,
      });
      await upsertIdentity(user.id);
      return { user, created: true, linked: false };
    });
  }

  async unlinkProvider(userId: string, provider: string, meta: ReqMeta): Promise<void> {
    const providers = await this.svc.users.providers(userId);
    if (!providers.includes(provider)) throw notFound('Sign-in method');
    if (providers.length <= 1) throw badRequest('Add another sign-in method before removing your last one.', 'last_provider');
    if (provider === 'password') await this.ctx.db.exec('DELETE FROM password_credentials WHERE user_id = $1', [userId]);
    else await this.ctx.db.exec('DELETE FROM user_identities WHERE user_id = $1 AND provider = $2', [userId, provider]);
    await this.svc.audit.logForUser(userId, 'auth.provider_unlink', { provider }, meta);
  }

  async deleteAccount(userId: string, password: string | undefined, meta: ReqMeta): Promise<void> {
    const cred = await this.ctx.db.one<{ hash: string }>('SELECT hash FROM password_credentials WHERE user_id = $1', [userId]);
    if (cred && (!password || !(await verifyPassword(password, cred.hash)))) throw forbidden('Password is incorrect.', 'invalid_credentials');
    const owned = await this.ctx.db.query<{ id: string; name: string; members: number }>(
      `SELECT w.id, w.name, (SELECT count(*) FROM workspace_members m WHERE m.workspace_id = w.id) AS members
       FROM workspaces w WHERE w.owner_id = $1 AND w.kind = 'team'`,
      [userId],
    );
    const shared = owned.filter((w) => Number(w.members) > 1);
    if (shared.length) throw conflict('Transfer ownership of your team workspaces before deleting your account.', 'owns_workspaces', { workspaces: shared.map((w) => ({ id: w.id, name: w.name })) });
    await this.svc.audit.logForUser(userId, 'auth.account_delete', {}, meta);
    await this.ctx.db.tx(async (tx) => {
      await tx.exec(`DELETE FROM workspaces WHERE owner_id = $1`, [userId]);
      await tx.exec(`DELETE FROM users WHERE id = $1`, [userId]);
    });
  }
}

// A valid scrypt hash of a random password, used to equalise timing for unknown emails.
const DUMMY_HASH = 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$' + 'A'.repeat(86);
