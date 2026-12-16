import { verifyIdToken } from './oidc';
import { formBody, OAuthError, readJson, requireParam, type Fetch, type OAuthProviderImpl } from './types';

/** Tenant id of personal Microsoft accounts (their email addresses are verified by Microsoft). */
const CONSUMER_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';

/** Microsoft identity platform (Entra ID / personal accounts), OIDC with PKCE. */
export function microsoftProvider(cfg: { clientId: string; clientSecret: string; tenant: string }, fetchImpl: Fetch): OAuthProviderImpl {
  const base = `https://login.microsoftonline.com/${encodeURIComponent(cfg.tenant)}`;
  const multiTenant = ['common', 'organizations', 'consumers'].includes(cfg.tenant);
  return {
    id: 'microsoft',
    pkce: true,
    nonce: true,
    authorizeUrl({ state, redirectUri, codeChallenge, nonce }) {
      return `${base}/oauth2/v2.0/authorize?${new URLSearchParams({
        client_id: cfg.clientId,
        response_type: 'code',
        redirect_uri: redirectUri,
        response_mode: 'query',
        scope: 'openid email profile',
        state,
        nonce: nonce!,
        code_challenge: codeChallenge!,
        code_challenge_method: 'S256',
        prompt: 'select_account',
      })}`;
    },
    async callback({ params, redirectUri, codeVerifier, nonce }) {
      const code = requireParam(params, 'code');
      const tok = await readJson<{ id_token?: string }>(
        await fetchImpl(`${base}/oauth2/v2.0/token`, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
          body: formBody({ client_id: cfg.clientId, client_secret: cfg.clientSecret, code, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: codeVerifier, scope: 'openid email profile' }),
        }),
        'Microsoft token exchange',
      );
      if (!tok.id_token) throw new OAuthError('provider_error', 'Microsoft did not return an id_token.');
      const claims = await verifyIdToken(fetchImpl, tok.id_token, {
        jwksUri: `${base}/discovery/v2.0/keys`,
        audience: cfg.clientId,
        nonce,
        // Multi-tenant apps get an issuer per tenant: it must match the token's own tenant id.
        issuer: (iss, p) => (multiTenant ? iss === `https://login.microsoftonline.com/${String(p.tid)}/v2.0` : iss === `https://login.microsoftonline.com/${cfg.tenant}/v2.0`),
      });
      const email = typeof claims.email === 'string' ? claims.email : typeof claims.preferred_username === 'string' && claims.preferred_username.includes('@') ? claims.preferred_username : null;
      // Work account emails are not verified unless the domain owner is (xms_edov).
      const verified = claims.tid === CONSUMER_TENANT || claims.xms_edov === true || claims.xms_edov === '1';
      return {
        provider: 'microsoft',
        providerUserId: `${String(claims.tid)}:${String(claims.oid ?? claims.sub)}`,
        email,
        emailVerified: !!email && verified,
        name: typeof claims.name === 'string' ? claims.name : null,
        avatarUrl: null,
        data: { tid: claims.tid ?? null },
      };
    },
  };
}
