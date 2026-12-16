import { importPKCS8, SignJWT } from 'jose';
import { emailVerifiedClaim, verifyIdToken } from './oidc';
import { formBody, OAuthError, readJson, requireParam, type Fetch, type OAuthProviderImpl } from './types';

export const APPLE = { authorize: 'https://appleid.apple.com/auth/authorize', token: 'https://appleid.apple.com/auth/token', jwks: 'https://appleid.apple.com/auth/keys', issuer: 'https://appleid.apple.com' };

/** Sign in with Apple's client_secret: an ES256 JWT signed with the .p8 key (valid for at most 6 months). */
export async function appleClientSecret(cfg: { clientId: string; teamId: string; keyId: string; privateKey: string }, now = new Date()): Promise<string> {
  const key = await importPKCS8(cfg.privateKey, 'ES256');
  const iat = Math.floor(now.getTime() / 1000);
  return new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: cfg.keyId })
    .setIssuer(cfg.teamId)
    .setSubject(cfg.clientId)
    .setAudience(APPLE.issuer)
    .setIssuedAt(iat)
    .setExpirationTime(iat + 300)
    .sign(key);
}

/** Sign in with Apple (response_mode=form_post: the callback arrives as a POST). */
export function appleProvider(cfg: { clientId: string; teamId: string; keyId: string; privateKey: string }, fetchImpl: Fetch): OAuthProviderImpl {
  return {
    id: 'apple',
    pkce: false,
    nonce: true,
    authorizeUrl({ state, redirectUri, nonce }) {
      return `${APPLE.authorize}?${new URLSearchParams({ client_id: cfg.clientId, redirect_uri: redirectUri, response_type: 'code', response_mode: 'form_post', scope: 'name email', state, nonce: nonce! })}`;
    },
    async callback({ params, redirectUri, nonce }) {
      const code = requireParam(params, 'code');
      const tok = await readJson<{ id_token?: string }>(
        await fetchImpl(APPLE.token, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
          body: formBody({ client_id: cfg.clientId, client_secret: await appleClientSecret(cfg), code, grant_type: 'authorization_code', redirect_uri: redirectUri }),
        }),
        'Apple token exchange',
      );
      if (!tok.id_token) throw new OAuthError('provider_error', 'Apple did not return an id_token.');
      const claims = await verifyIdToken(fetchImpl, tok.id_token, { jwksUri: APPLE.jwks, audience: cfg.clientId, issuer: APPLE.issuer, nonce });
      // Apple sends the user's name only on the first authorisation, as a JSON form field.
      let name: string | null = null;
      if (params.user) {
        try {
          const u = JSON.parse(params.user) as { name?: { firstName?: string; lastName?: string } };
          name = [u.name?.firstName, u.name?.lastName].filter(Boolean).join(' ') || null;
        } catch {
          /* ignore */
        }
      }
      const email = typeof claims.email === 'string' ? claims.email : null;
      return {
        provider: 'apple',
        providerUserId: String(claims.sub),
        email,
        emailVerified: !!email && emailVerifiedClaim(claims.email_verified),
        name,
        avatarUrl: null,
        data: { privateRelay: claims.is_private_email === true || claims.is_private_email === 'true' },
      };
    },
  };
}
