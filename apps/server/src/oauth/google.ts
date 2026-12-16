import { emailVerifiedClaim, verifyIdToken } from './oidc';
import { formBody, OAuthError, readJson, requireParam, type Fetch, type OAuthProviderImpl } from './types';

export const GOOGLE = {
  authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  jwks: 'https://www.googleapis.com/oauth2/v3/certs',
  issuers: ['https://accounts.google.com', 'accounts.google.com'],
};

/** Google sign-in (OpenID Connect, authorization code + PKCE + nonce). */
export function googleProvider(cfg: { clientId: string; clientSecret: string }, fetchImpl: Fetch): OAuthProviderImpl {
  return {
    id: 'google',
    pkce: true,
    nonce: true,
    authorizeUrl({ state, redirectUri, codeChallenge, nonce }) {
      const u = new URL(GOOGLE.authorize);
      u.search = new URLSearchParams({
        client_id: cfg.clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid email profile',
        state,
        nonce: nonce!,
        code_challenge: codeChallenge!,
        code_challenge_method: 'S256',
        prompt: 'select_account',
      }).toString();
      return u.toString();
    },
    async callback({ params, redirectUri, codeVerifier, nonce }) {
      const code = requireParam(params, 'code');
      const tok = await readJson<{ id_token?: string }>(
        await fetchImpl(GOOGLE.token, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
          body: formBody({ code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: codeVerifier }),
        }),
        'Google token exchange',
      );
      if (!tok.id_token) throw new OAuthError('provider_error', 'Google did not return an id_token.');
      const claims = await verifyIdToken(fetchImpl, tok.id_token, { jwksUri: GOOGLE.jwks, audience: cfg.clientId, issuer: GOOGLE.issuers, nonce });
      return {
        provider: 'google',
        providerUserId: String(claims.sub),
        email: typeof claims.email === 'string' ? claims.email : null,
        emailVerified: emailVerifiedClaim(claims.email_verified),
        name: typeof claims.name === 'string' ? claims.name : null,
        avatarUrl: typeof claims.picture === 'string' ? claims.picture : null,
        data: { hd: claims.hd ?? null },
      };
    },
  };
}
