import { OAuthError, requireParam, type Fetch, type OAuthProviderImpl } from './types';

interface WxError {
  errcode?: number;
  errmsg?: string;
}

async function wx<T>(fetchImpl: Fetch, url: string, what: string): Promise<T> {
  const res = await fetchImpl(url);
  // WeChat answers 200 with text/plain JSON and reports failures in errcode.
  let data: T & WxError;
  try {
    data = JSON.parse(await res.text()) as T & WxError;
  } catch {
    throw new OAuthError('provider_error', `${what}: unexpected response`);
  }
  if (data.errcode) throw new OAuthError('provider_error', `${what} failed: ${data.errcode} ${data.errmsg ?? ''}`.trim());
  return data;
}

/** WeChat Open Platform website application (QR code sign-in, snsapi_login). */
export function wechatProvider(cfg: { appId: string; appSecret: string }, fetchImpl: Fetch): OAuthProviderImpl {
  return {
    id: 'wechat',
    pkce: false,
    nonce: false,
    authorizeUrl({ state, redirectUri }) {
      return `https://open.weixin.qq.com/connect/qrconnect?${new URLSearchParams({ appid: cfg.appId, redirect_uri: redirectUri, response_type: 'code', scope: 'snsapi_login', state })}#wechat_redirect`;
    },
    async callback({ params }) {
      const code = requireParam(params, 'code');
      const tok = await wx<{ access_token: string; openid: string; unionid?: string }>(
        fetchImpl,
        `https://api.weixin.qq.com/sns/oauth2/access_token?${new URLSearchParams({ appid: cfg.appId, secret: cfg.appSecret, code, grant_type: 'authorization_code' })}`,
        'WeChat token exchange',
      );
      const info = await wx<{ openid: string; nickname?: string; headimgurl?: string; unionid?: string }>(
        fetchImpl,
        `https://api.weixin.qq.com/sns/userinfo?${new URLSearchParams({ access_token: tok.access_token, openid: tok.openid, lang: 'zh_CN' })}`,
        'WeChat user info',
      );
      if (info.openid !== tok.openid) throw new OAuthError('provider_error', 'WeChat user info does not match the token.');
      return {
        provider: 'wechat',
        providerUserId: tok.openid,
        // unionid is the same across all apps of one Open Platform account.
        unionId: info.unionid ?? tok.unionid ?? null,
        email: null,
        emailVerified: false,
        name: info.nickname || null,
        avatarUrl: info.headimgurl || null,
        data: { appId: cfg.appId },
      };
    },
  };
}
