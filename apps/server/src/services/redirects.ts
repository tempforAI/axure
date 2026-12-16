import type { Ctx } from '../context';
import { newId, randomToken, sha256, safeEqual } from '../lib/crypto';
import { addMs, MINUTE } from '../lib/time';

export const BINDING_COOKIE = 'pt_oauth';

export interface StoredState<T = Record<string, unknown>> {
  kind: string;
  provider: string;
  data: T;
}

/**
 * Server-side state for browser redirect flows (OAuth, enterprise SSO, Slack install).
 * The `state` parameter is a random id; a cookie holding a second random value binds the flow
 * to the browser that started it (prevents login CSRF). PKCE verifiers and nonces never leave the server.
 */
export class RedirectFlowService {
  constructor(private ctx: Ctx) {}

  async create<T extends Record<string, unknown>>(kind: string, provider: string, data: T, existingBinding?: string | null): Promise<{ state: string; binding: string }> {
    const binding = existingBinding && existingBinding.length >= 32 && existingBinding.length < 100 ? existingBinding : randomToken(24);
    const state = newId(32);
    await this.ctx.db.exec(`DELETE FROM oauth_states WHERE expires_at < now()`);
    await this.ctx.db.exec(`INSERT INTO oauth_states (id, kind, provider, binding_hash, data, expires_at) VALUES ($1, $2, $3, $4, $5, $6)`, [
      state,
      kind,
      provider,
      sha256(binding),
      JSON.stringify(data),
      addMs(this.ctx.now(), 15 * MINUTE),
    ]);
    return { state, binding };
  }

  /** Consume a state once. Returns null when unknown, expired, of another kind or bound to another browser. */
  async consume<T>(kind: string, state: string | undefined, binding: string | undefined): Promise<StoredState<T> | null> {
    if (!state || typeof state !== 'string' || state.length > 100) return null;
    const row = await this.ctx.db.one<{ kind: string; provider: string; binding_hash: string; data: T; expires_at: Date }>(`DELETE FROM oauth_states WHERE id = $1 RETURNING *`, [state]);
    if (!row || row.kind !== kind || row.expires_at < this.ctx.now()) return null;
    if (!binding || !safeEqual(sha256(binding), row.binding_hash)) return null;
    return { kind: row.kind, provider: row.provider, data: row.data };
  }

  /** Redirect targets the app may receive codes at: the web app, configured origins, the desktop scheme. */
  isAllowedRedirect(raw: string | undefined | null): boolean {
    if (!raw || typeof raw !== 'string' || raw.length > 2000) return false;
    let u: URL;
    try {
      u = new URL(raw);
    } catch {
      return false;
    }
    if (u.username || u.password) return false;
    if (u.protocol === `${this.ctx.config.desktopScheme}:`) return true;
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const allowed = new Set([this.ctx.config.publicAppUrl, ...this.ctx.config.corsOrigins].map(originOf).filter(Boolean));
    if (allowed.has(u.origin)) return true;
    // Desktop apps may listen on a loopback port during development.
    if (!this.ctx.config.production && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true;
    return false;
  }

  /** Append query parameters to the app redirect, before any hash. */
  withParams(redirect: string, params: Record<string, string>): string {
    const u = new URL(redirect);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    return u.toString();
  }
}

function originOf(v: string): string {
  try {
    return new URL(v).origin;
  } catch {
    return '';
  }
}
