import { createHmac } from 'node:crypto';
import { OAuthError, readJson, requireParam, type Fetch, type OAuthProviderImpl } from './types';

const GRAPH = 'https://graph.facebook.com/v19.0';

/** Facebook Login (Graph API). Facebook only returns confirmed email addresses. */
export function facebookProvider(cfg: { appId: string; appSecret: string }, fetchImpl: Fetch): OAuthProviderImpl {
  return {
    id: 'facebook',
    pkce: false,
    nonce: false,
    authorizeUrl({ state, redirectUri }) {
      return `https://www.facebook.com/v19.0/dialog/oauth?${new URLSearchParams({ client_id: cfg.appId, redirect_uri: redirectUri, state, scope: 'email,public_profile', response_type: 'code' })}`;
    },
    async callback({ params, redirectUri }) {
      const code = requireParam(params, 'code');
      const tok = await readJson<{ access_token?: string }>(
        await fetchImpl(`${GRAPH}/oauth/access_token?${new URLSearchParams({ client_id: cfg.appId, client_secret: cfg.appSecret, redirect_uri: redirectUri, code })}`),
        'Facebook token exchange',
      );
      if (!tok.access_token) throw new OAuthError('provider_error', 'Facebook did not return an access token.');
      const proof = createHmac('sha256', cfg.appSecret).update(tok.access_token).digest('hex');
      const me = await readJson<{ id: string; name?: string; email?: string; picture?: { data?: { url?: string } } }>(
        await fetchImpl(`${GRAPH}/me?${new URLSearchParams({ fields: 'id,name,email,picture.type(large)', access_token: tok.access_token, appsecret_proof: proof })}`),
        'Facebook profile',
      );
      return {
        provider: 'facebook',
        providerUserId: me.id,
        email: me.email ?? null,
        emailVerified: !!me.email,
        name: me.name ?? null,
        avatarUrl: me.picture?.data?.url ?? null,
      };
    },
  };
}
