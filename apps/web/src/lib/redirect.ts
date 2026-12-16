/**
 * Only same-origin hash routes may be used as post-login redirects: a path that starts with a
 * single "/" and contains no scheme, backslash, whitespace or protocol-relative prefix.
 */
export function safeRedirect(raw: string | null | undefined, fallback = '/app'): string {
  if (!raw || typeof raw !== 'string') return fallback;
  let r = raw.trim();
  if (r.startsWith('#')) r = r.slice(1);
  if (r.length > 1000) return fallback;
  if (!r.startsWith('/') || r.startsWith('//')) return fallback;
  if (/[\\\s]/.test(r)) return fallback;
  // No scheme anywhere before the first "?" (e.g. "/javascript:..." is harmless in a hash route, but reject anyway).
  const path = r.split('?')[0]!;
  if (path.includes(':')) return fallback;
  if (/^\/(login|register|auth\/callback)(\/|\?|$)/.test(r)) return fallback;
  return r;
}

const POST_LOGIN_KEY = 'prototyle.postLoginRedirect';

export function rememberRedirect(r: string): void {
  try {
    sessionStorage.setItem(POST_LOGIN_KEY, safeRedirect(r));
  } catch {
    /* ignore */
  }
}

export function takeRememberedRedirect(): string | null {
  try {
    const v = sessionStorage.getItem(POST_LOGIN_KEY);
    sessionStorage.removeItem(POST_LOGIN_KEY);
    return v ? safeRedirect(v) : null;
  } catch {
    return null;
  }
}

/** Login route that returns to `to` afterwards. */
export function loginPath(to?: string): string {
  const target = to ? safeRedirect(to, '') : '';
  return target ? `/login?redirect=${encodeURIComponent(target)}` : '/login';
}
