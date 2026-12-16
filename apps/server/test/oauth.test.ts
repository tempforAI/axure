import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { rsa2Sign, rsa2Verify, signContent } from '../src/lib/alipay';
import { call, createTestApp, json, registerUser, type TestApp } from './helpers';
import { bare, rsaPair } from './keys';

const appKeys = rsaPair(); // the merchant/app key pair (we sign requests)
const alipayKeys = rsaPair(); // Alipay's key pair (Alipay signs responses)

let t: TestApp;
let googleKey: CryptoKey;
let googleJwk: Record<string, unknown>;

beforeAll(async () => {
  t = await createTestApp({
    GOOGLE_CLIENT_ID: 'google-client',
    GOOGLE_CLIENT_SECRET: 'google-secret',
    GITHUB_CLIENT_ID: 'gh-client',
    GITHUB_CLIENT_SECRET: 'gh-secret',
    WECHAT_APP_ID: 'wx-app',
    WECHAT_APP_SECRET: 'wx-secret',
    ALIPAY_APP_ID: '2021000000000001',
    ALIPAY_PRIVATE_KEY: bare(appKeys.privateKey),
    ALIPAY_PUBLIC_KEY: bare(alipayKeys.publicKey),
  });
  const kp = await generateKeyPair('RS256');
  googleKey = kp.privateKey as CryptoKey;
  googleJwk = { ...(await exportJWK(kp.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
});

const REDIRECT = 'http://app.test/#/auth/callback';

/** Runs /start and returns the provider URL plus the browser-binding cookie. */
async function start(provider: string, redirect = REDIRECT, extra = '') {
  const r = await t.app.inject({ method: 'GET', url: `/api/v1/auth/oauth/${provider}/start?redirect=${encodeURIComponent(redirect)}${extra}` });
  const setCookie = String(r.headers['set-cookie'] ?? '');
  const cookie = setCookie.split(';')[0]!;
  return { status: r.statusCode, location: r.headers.location ? new URL(String(r.headers.location)) : null, cookie, body: r.body };
}

async function callback(provider: string, params: Record<string, string>, cookie: string, method: 'GET' | 'POST' = 'GET') {
  const qs = new URLSearchParams(params).toString();
  const r =
    method === 'GET'
      ? await t.app.inject({ method: 'GET', url: `/api/v1/auth/oauth/${provider}/callback?${qs}`, headers: { cookie } })
      : await t.app.inject({ method: 'POST', url: `/api/v1/auth/oauth/${provider}/callback`, headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, payload: qs });
  expect(r.statusCode).toBe(302);
  return new URL(String(r.headers.location));
}

async function exchange(location: URL) {
  const code = location.searchParams.get('code');
  expect(location.searchParams.get('error_description')).toBeNull();
  expect(code).toBeTruthy();
  const r = await call(t.app, 'POST', '/auth/exchange', { body: { code } });
  expect(r.status).toBe(200);
  return r.body;
}

describe('OAuth start', () => {
  it('lists configured providers', async () => {
    const r = await call(t.app, 'GET', '/auth/providers');
    expect(r.body.oauth.sort()).toEqual(['alipay', 'github', 'google', 'wechat']);
  });

  it('rejects redirects outside the app and the desktop scheme', async () => {
    expect((await start('google', 'https://evil.example.com/')).status).toBe(400);
    expect((await start('google', 'prototyle://auth/callback')).status).toBe(302);
  });

  it('returns 501 for providers without keys', async () => {
    const r = await start('facebook');
    expect(r.status).toBe(501);
  });
});

describe('Google (OIDC)', () => {
  it('verifies the id_token (signature, audience, nonce) and signs the user in', async () => {
    const s = await start('google');
    expect(s.location!.origin).toBe('https://accounts.google.com');
    const state = s.location!.searchParams.get('state')!;
    const nonce = s.location!.searchParams.get('nonce')!;
    expect(s.location!.searchParams.get('code_challenge_method')).toBe('S256');

    const idToken = await new SignJWT({ email: 'gina@gmail.com', email_verified: true, name: 'Gina', nonce })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer('https://accounts.google.com')
      .setAudience('google-client')
      .setSubject('google-user-1')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(googleKey);
    t.fetch.on('POST', 'https://oauth2.googleapis.com/token', ({ body }) => {
      const p = new URLSearchParams(body);
      expect(p.get('code')).toBe('auth-code');
      expect(p.get('code_verifier')).toBeTruthy();
      expect(p.get('redirect_uri')).toBe('http://api.test/api/v1/auth/oauth/google/callback');
      return json({ id_token: idToken, access_token: 'x' });
    });
    t.fetch.on('GET', 'https://www.googleapis.com/oauth2/v3/certs', () => json({ keys: [googleJwk] }));

    const loc = await callback('google', { code: 'auth-code', state }, s.cookie);
    expect(loc.origin + loc.pathname).toBe('http://app.test/');
    expect(loc.hash).toBe('#/auth/callback');
    const auth = await exchange(loc);
    expect(auth.user.email).toBe('gina@gmail.com');
    expect(auth.user.emailVerified).toBe(true);
    expect(auth.user.providers).toContain('google');
    // One-time codes cannot be replayed.
    const again = await call(t.app, 'POST', '/auth/exchange', { body: { code: loc.searchParams.get('code') } });
    expect(again.status).toBe(401);
  });

  it('rejects a token with the wrong nonce', async () => {
    const s = await start('google');
    const state = s.location!.searchParams.get('state')!;
    const idToken = await new SignJWT({ email: 'x@gmail.com', email_verified: true, nonce: 'wrong' })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer('https://accounts.google.com')
      .setAudience('google-client')
      .setSubject('google-user-2')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(googleKey);
    t.fetch.on('POST', 'https://oauth2.googleapis.com/token', () => json({ id_token: idToken }));
    const loc = await callback('google', { code: 'c', state }, s.cookie);
    expect(loc.searchParams.get('error')).toBe('invalid_token');
  });

  it('rejects a callback without the binding cookie (login CSRF)', async () => {
    const s = await start('google');
    const state = s.location!.searchParams.get('state')!;
    const loc = await callback('google', { code: 'c', state }, 'pt_oauth=forged');
    expect(loc.searchParams.get('error')).toBe('invalid_state');
  });
});

describe('GitHub', () => {
  it('uses the primary verified email and links to an existing verified account', async () => {
    // An existing account with a verified email gets the GitHub identity linked.
    const existing = await registerUser(t.app, { email: 'octo@example.com' });
    await t.db.exec(`UPDATE users SET email_verified = true WHERE id = $1`, [existing.user.id]);

    const s = await start('github');
    const state = s.location!.searchParams.get('state')!;
    t.fetch.on('POST', 'https://github.com/login/oauth/access_token', () => json({ access_token: 'gh-token' }));
    t.fetch.on('GET', 'https://api.github.com/user/emails', ({ headers }) => {
      expect(headers.get('authorization')).toBe('Bearer gh-token');
      return json([
        { email: 'other@example.com', primary: false, verified: true },
        { email: 'octo@example.com', primary: true, verified: true },
      ]);
    });
    t.fetch.on('GET', 'https://api.github.com/user', () => json({ id: 42, login: 'octocat', name: null, avatar_url: 'https://avatars.example/1' }));
    const auth = await exchange(await callback('github', { code: 'gh-code', state }, s.cookie));
    expect(auth.user.id).toBe(existing.user.id);
    expect(auth.user.providers.sort()).toEqual(['github', 'password']);
  });
});

describe('WeChat', () => {
  it('signs in by openid and keeps the unionid', async () => {
    const s = await start('wechat');
    expect(s.location!.host).toBe('open.weixin.qq.com');
    const state = s.location!.searchParams.get('state')!;
    t.fetch.on('GET', 'https://api.weixin.qq.com/sns/oauth2/access_token', ({ url }) => {
      expect(url.searchParams.get('appid')).toBe('wx-app');
      expect(url.searchParams.get('code')).toBe('wx-code');
      // WeChat answers text/plain.
      return new Response(JSON.stringify({ access_token: 'wx-at', openid: 'o-123', unionid: 'u-999' }), { headers: { 'content-type': 'text/plain' } });
    });
    t.fetch.on('GET', 'https://api.weixin.qq.com/sns/userinfo', () => json({ openid: 'o-123', nickname: '小明', headimgurl: 'https://wx.qlogo.cn/x', unionid: 'u-999' }));
    const auth = await exchange(await callback('wechat', { code: 'wx-code', state }, s.cookie));
    expect(auth.user.name).toBe('小明');
    expect(auth.user.providers).toContain('wechat');
    const row = await t.db.one<{ unionid: string }>(`SELECT unionid FROM user_identities WHERE provider = 'wechat' AND provider_user_id = 'o-123'`);
    expect(row?.unionid).toBe('u-999');
  });

  it('reports WeChat errcode failures back to the app', async () => {
    const s = await start('wechat');
    const state = s.location!.searchParams.get('state')!;
    t.fetch.on('GET', 'https://api.weixin.qq.com/sns/oauth2/access_token', () => json({ errcode: 40029, errmsg: 'invalid code' }));
    const loc = await callback('wechat', { code: 'bad', state }, s.cookie);
    expect(loc.searchParams.get('error')).toBe('provider_error');
  });
});

describe('Alipay (RSA2)', () => {
  /** Mimics the Alipay gateway: checks our request signature and signs the response. */
  function gateway(handlers: Record<string, () => Record<string, unknown>>, tamper = false) {
    t.fetch.on('POST', 'https://openapi.alipay.com/gateway.do', ({ body }) => {
      const params = Object.fromEntries(new URLSearchParams(body));
      expect(params.sign_type).toBe('RSA2');
      expect(rsa2Verify(signContent(params), params.sign!, appKeys.publicKey)).toBe(true);
      const method = params.method!;
      const key = `${method.replace(/\./g, '_')}_response`;
      const payload = JSON.stringify(handlers[method]!());
      const sign = rsa2Sign(tamper ? payload.replace('"', '" ') : payload, alipayKeys.privateKey);
      return new Response(`{"${key}":${payload},"sign":"${sign}"}`, { headers: { 'content-type': 'text/html;charset=utf-8' } });
    });
  }

  it('exchanges the auth_code, verifies signed responses and signs the user in', async () => {
    const s = await start('alipay');
    expect(s.location!.host).toBe('openauth.alipay.com');
    const state = s.location!.searchParams.get('state')!;
    gateway({
      'alipay.system.oauth.token': () => ({ access_token: 'ali-at', user_id: '2088000000000001', expires_in: 1296000 }),
      'alipay.user.info.share': () => ({ code: '10000', msg: 'Success', user_id: '2088000000000001', nick_name: '支付宝用户', avatar: 'https://tfs.alipayobjects.com/a.png' }),
    });
    const auth = await exchange(await callback('alipay', { auth_code: 'ali-code', state, app_id: '2021000000000001' }, s.cookie));
    expect(auth.user.name).toBe('支付宝用户');
    expect(auth.user.providers).toContain('alipay');
  });

  it('rejects responses whose signature does not verify', async () => {
    const s = await start('alipay');
    const state = s.location!.searchParams.get('state')!;
    gateway({ 'alipay.system.oauth.token': () => ({ access_token: 'ali-at', user_id: '2088' }), 'alipay.user.info.share': () => ({ code: '10000' }) }, true);
    const loc = await callback('alipay', { auth_code: 'ali-code', state }, s.cookie);
    expect(loc.searchParams.get('error')).toBe('provider_error');
    expect(loc.searchParams.get('error_description')).toMatch(/signature/i);
  });
});

describe('account linking', () => {
  it('links a provider to the signed-in user and refuses to unlink the last method', async () => {
    const u = await registerUser(t.app);
    const s = await start('wechat', REDIRECT, `&link=${encodeURIComponent(u.token)}`);
    const state = s.location!.searchParams.get('state')!;
    t.fetch.on('GET', 'https://api.weixin.qq.com/sns/oauth2/access_token', () => json({ access_token: 'a', openid: 'o-link' }));
    t.fetch.on('GET', 'https://api.weixin.qq.com/sns/userinfo', () => json({ openid: 'o-link', nickname: 'L' }));
    const loc = await callback('wechat', { code: 'c', state }, s.cookie);
    expect(loc.searchParams.get('linked')).toBe('wechat');
    const me = await call(t.app, 'GET', '/me', { token: u.token });
    expect(me.body.providers.sort()).toEqual(['password', 'wechat']);
    const un = await call(t.app, 'DELETE', '/me/providers/wechat', { token: u.token });
    expect(un.status).toBeLessThan(300);
    const last = await call(t.app, 'DELETE', '/me/providers/password', { token: u.token });
    expect(last.status).toBeGreaterThanOrEqual(400);
  });
});
