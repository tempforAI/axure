/** Runtime configuration from Vite env variables. Mutable so tests can point it elsewhere. */
export const config = {
  /** Server origin without a trailing slash; empty = offline / local-only mode. */
  apiUrl: String(import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, ''),
  /** Base URL the app is served from (Vite `base`). */
  baseUrl: String(import.meta.env.BASE_URL ?? '/'),
};

export function cloudEnabled(): boolean {
  return !!config.apiUrl;
}

/** Absolute URL of the app root (without hash), e.g. https://example.com/prototyle/ */
export function appRootUrl(): string {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}`;
}

/** Absolute URL for a hash route, e.g. appUrl('/auth/callback') → https://host/base/#/auth/callback */
export function appUrl(route: string): string {
  return `${appRootUrl()}#${route.startsWith('/') ? route : `/${route}`}`;
}

export function playerBundleUrl(): string {
  return `${config.baseUrl}prototyle-player.js`;
}
