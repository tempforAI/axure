import { DEEP_LINK_SCHEME, type AuthCallback } from '../shared/ipc';

/**
 * Parse `prototyle://auth/callback?code=...` (or `?error=...`). Anything else returns null.
 * Codes are opaque short strings; overly long or odd values are rejected.
 */
export function parseAuthDeepLink(raw: unknown): AuthCallback | null {
  if (typeof raw !== 'string' || raw.length > 4096) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== `${DEEP_LINK_SCHEME}:`) return null;
  // `prototyle://auth/callback` parses as host "auth" + path "/callback".
  const route = `${url.host}${url.pathname}`.replace(/\/+$/, '').toLowerCase();
  if (route !== 'auth/callback') return null;
  const code = url.searchParams.get('code');
  if (code !== null) {
    if (!/^[A-Za-z0-9._~-]{8,512}$/.test(code)) return null;
    return { code };
  }
  const error = url.searchParams.get('error');
  if (error !== null) {
    const description = url.searchParams.get('error_description') ?? undefined;
    return { error: error.slice(0, 100), description: description?.slice(0, 300) };
  }
  return null;
}

/** Find a deep link among command-line arguments (Windows / Linux pass it on argv). */
export function deepLinkFromArgv(argv: readonly string[]): string | null {
  const prefix = `${DEEP_LINK_SCHEME}://`;
  return argv.find((a) => a.toLowerCase().startsWith(prefix)) ?? null;
}
