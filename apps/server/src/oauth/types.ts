import type { ExternalProfile } from '../services/auth';

export interface AuthorizeParams {
  state: string;
  redirectUri: string;
  codeChallenge?: string;
  nonce?: string;
}

export interface CallbackParams {
  /** All query (GET) or form (POST) parameters of the callback. */
  params: Record<string, string>;
  redirectUri: string;
  codeVerifier?: string;
  nonce?: string;
}

/** One sign-in provider. Each implementation only talks HTTP through the injected fetch. */
export interface OAuthProviderImpl {
  id: string;
  /** Whether the provider gets a PKCE code challenge. */
  pkce: boolean;
  /** Whether an OIDC nonce is sent and checked. */
  nonce: boolean;
  authorizeUrl(p: AuthorizeParams): Promise<string> | string;
  /** Exchange the callback for a profile; throws OAuthError on failure. */
  callback(p: CallbackParams): Promise<ExternalProfile>;
}

export class OAuthError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = 'OAuthError';
  }
}

export type Fetch = typeof fetch;

export async function readJson<T>(res: Response, what: string): Promise<T> {
  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new OAuthError('provider_error', `${what}: unexpected response (${res.status})`);
  }
  if (!res.ok) {
    const d = data as { error?: unknown; error_description?: string; message?: string };
    const msg = d.error_description ?? d.message ?? (typeof d.error === 'string' ? d.error : JSON.stringify(d.error ?? d));
    throw new OAuthError('provider_error', `${what} failed (${res.status}): ${msg}`);
  }
  return data as T;
}

export function formBody(params: Record<string, string | undefined>): URLSearchParams {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) out.set(k, v);
  return out;
}

export function requireParam(p: Record<string, string>, key: string): string {
  if (p.error) throw new OAuthError(p.error === 'access_denied' ? 'access_denied' : 'provider_error', p.error_description || p.error);
  const v = p[key];
  if (!v) throw new OAuthError('invalid_callback', `Missing ${key} in the callback.`);
  return v;
}
