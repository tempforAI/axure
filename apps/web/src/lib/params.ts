/**
 * Servers append query parameters to redirect URLs before the hash (https://host/#/route → https://host/?code=x#/route),
 * so values may arrive in `window.location.search` or in the hash route's own query string.
 */
export function readReturnParam(name: string, hashParams?: URLSearchParams): string | null {
  const fromHash = hashParams?.get(name);
  if (fromHash) return fromHash;
  try {
    return new URLSearchParams(window.location.search).get(name);
  } catch {
    return null;
  }
}

/** Remove the pre-hash query string (one-time codes must not linger in the address bar or history). */
export function clearReturnParams(): void {
  try {
    if (window.location.search) window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.hash}`);
  } catch {
    /* ignore */
  }
}
