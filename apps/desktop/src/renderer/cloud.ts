import { ApiClient, type AuthTokens, type TokenStore } from '@prototyle/api';
import type { DesktopApi } from '../shared/desktop-api';
import { AUTH_REDIRECT_URL } from '../shared/ipc';

/**
 * Tokens live in the main process (encrypted with the OS keychain). ApiClient needs a synchronous
 * store, so the renderer keeps a copy in memory and writes changes through.
 */
export function createDesktopTokenStore(desktop: DesktopApi, initial: AuthTokens | null, onChange?: (t: AuthTokens | null) => void): TokenStore {
  let current = initial;
  return {
    get: () => current,
    set(tokens) {
      current = tokens ? { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, expiresIn: tokens.expiresIn } : null;
      void desktop.setTokens(current);
      onChange?.(current);
    },
  };
}

export function createApi(serverUrl: string, tokens: TokenStore, onSignedOut: () => void): ApiClient {
  return new ApiClient({ baseUrl: serverUrl, tokens, onSignedOut });
}

/** Web sign-in page that returns to the app through the prototyle:// deep link. */
export function webSignInUrl(webAppUrl: string): string | null {
  if (!webAppUrl) return null;
  return `${webAppUrl.replace(/\/$/, '')}/#/desktop-signin`;
}

export { AUTH_REDIRECT_URL };
