import { AlipayClient, AlipayError } from '../lib/alipay';
import { OAuthError, requireParam, type Fetch, type OAuthProviderImpl } from './types';

/** Alipay sign-in: auth_code → alipay.system.oauth.token → alipay.user.info.share (RSA2 signed). */
export function alipayProvider(cfg: { appId: string; privateKey: string; alipayPublicKey: string; gateway: string }, fetchImpl: Fetch, now?: () => Date): OAuthProviderImpl {
  const client = new AlipayClient(cfg, fetchImpl, now);
  const authorizeBase = cfg.gateway.includes('alipaydev') || cfg.gateway.includes('sandbox') ? 'https://openauth-sandbox.dl.alipaydev.com' : 'https://openauth.alipay.com';
  return {
    id: 'alipay',
    pkce: false,
    nonce: false,
    authorizeUrl({ state, redirectUri }) {
      return `${authorizeBase}/oauth2/publicAppAuthorize.htm?${new URLSearchParams({ app_id: cfg.appId, scope: 'auth_user', redirect_uri: redirectUri, state })}`;
    },
    async callback({ params }) {
      const code = requireParam(params, 'auth_code');
      try {
        const tok = await client.call<{ access_token: string; user_id?: string; open_id?: string }>('alipay.system.oauth.token', { grant_type: 'authorization_code', code });
        const info = await client.call<{ user_id?: string; open_id?: string; nick_name?: string; avatar?: string }>('alipay.user.info.share', { auth_token: tok.access_token });
        const id = tok.open_id ?? tok.user_id ?? info.open_id ?? info.user_id;
        if (!id) throw new OAuthError('provider_error', 'Alipay did not return a user id.');
        return { provider: 'alipay', providerUserId: id, email: null, emailVerified: false, name: info.nick_name || null, avatarUrl: info.avatar || null };
      } catch (err) {
        if (err instanceof AlipayError) throw new OAuthError('provider_error', `Alipay: ${err.message}`);
        throw err;
      }
    },
  };
}
