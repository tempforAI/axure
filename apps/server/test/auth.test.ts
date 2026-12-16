import { beforeAll, describe, expect, it } from 'vitest';
import { call, createTestApp, registerUser, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});

describe('health', () => {
  it('reports ok', async () => {
    const r = await call(t.app, 'GET', '/health');
    expect(r.status).toBe(200);
    expect(r.body.ok ?? r.body.status).toBeTruthy();
  });
});

describe('email/password auth', () => {
  it('registers, creates a personal workspace and sends a verification mail', async () => {
    const r = await call(t.app, 'POST', '/auth/register', { body: { email: 'Alice@Example.com', password: 'longpassword', name: 'Alice' } });
    expect(r.status).toBe(200);
    expect(r.body.user.email).toBe('alice@example.com');
    expect(r.body.accessToken).toBeTypeOf('string');
    expect(r.body.refreshToken).toBeTypeOf('string');
    expect(r.body.expiresIn).toBe(900);
    expect(t.mailer.to('alice@example.com').length).toBeGreaterThan(0);
    const ws = await call(t.app, 'GET', '/workspaces', { token: r.body.accessToken });
    expect(ws.body.some((w: any) => w.kind === 'personal')).toBe(true);
  });

  it('rejects duplicate emails, weak passwords and malformed bodies', async () => {
    const dup = await call(t.app, 'POST', '/auth/register', { body: { email: 'alice@example.com', password: 'longpassword', name: 'A' } });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBeTypeOf('string');
    const weak = await call(t.app, 'POST', '/auth/register', { body: { email: 'weak@example.com', password: 'short', name: 'W' } });
    expect(weak.status).toBe(400);
    const bad = await call(t.app, 'POST', '/auth/register', { body: { email: 'nope' } });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('validation_error');
  });

  it('logs in with the right password only', async () => {
    const ok = await call(t.app, 'POST', '/auth/login', { body: { email: 'alice@example.com', password: 'longpassword' } });
    expect(ok.status).toBe(200);
    const me = await call(t.app, 'GET', '/me', { token: ok.body.accessToken });
    expect(me.status).toBe(200);
    expect(me.body.providers).toContain('password');
    const bad = await call(t.app, 'POST', '/auth/login', { body: { email: 'alice@example.com', password: 'wrongpassword' } });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe('invalid_credentials');
  });

  it('requires a token for protected routes', async () => {
    const r = await call(t.app, 'GET', '/me');
    expect(r.status).toBe(401);
    const r2 = await call(t.app, 'GET', '/me', { token: 'garbage' });
    expect(r2.status).toBe(401);
  });

  it('rotates refresh tokens and detects reuse', async () => {
    const u = await registerUser(t.app);
    const r1 = await call(t.app, 'POST', '/auth/refresh', { body: { refreshToken: u.refreshToken } });
    expect(r1.status).toBe(200);
    expect(r1.body.refreshToken).not.toBe(u.refreshToken);
    // The rotated token works once more.
    const r2 = await call(t.app, 'POST', '/auth/refresh', { body: { refreshToken: r1.body.refreshToken } });
    expect(r2.status).toBe(200);
    // Replaying the first token is reuse: the whole session is revoked.
    const replay = await call(t.app, 'POST', '/auth/refresh', { body: { refreshToken: u.refreshToken } });
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('refresh_token_reused');
    const after = await call(t.app, 'POST', '/auth/refresh', { body: { refreshToken: r2.body.refreshToken } });
    expect(after.status).toBe(401);
    const me = await call(t.app, 'GET', '/me', { token: r2.body.accessToken });
    expect(me.status).toBe(401);
  });

  it('logout revokes the session', async () => {
    const u = await registerUser(t.app);
    const out = await call(t.app, 'POST', '/auth/logout', { token: u.token, body: { refreshToken: u.refreshToken } });
    expect(out.status).toBeLessThan(300);
    const r = await call(t.app, 'POST', '/auth/refresh', { body: { refreshToken: u.refreshToken } });
    expect(r.status).toBe(401);
  });

  it('lists and revokes sessions', async () => {
    const u = await registerUser(t.app, { email: 'sess@example.com' });
    const second = await call(t.app, 'POST', '/auth/login', { body: { email: 'sess@example.com', password: 'correct horse battery' } });
    const list = await call(t.app, 'GET', '/me/sessions', { token: u.token });
    expect(list.body.length).toBe(2);
    const other = list.body.find((s: any) => !s.current);
    expect(other).toBeTruthy();
    const del = await call(t.app, 'DELETE', `/me/sessions/${other.id}`, { token: u.token });
    expect(del.status).toBeLessThan(300);
    const me = await call(t.app, 'GET', '/me', { token: second.body.accessToken });
    expect(me.status).toBe(401);
  });

  it('verifies email and resets passwords via mailed tokens', async () => {
    const u = await registerUser(t.app, { email: 'reset@example.com' });
    const verifyMail = t.mailer.to('reset@example.com').at(-1)!;
    const vtoken = /#\/verify-email\/([A-Za-z0-9_-]+)/.exec(verifyMail.text)![1];
    const v = await call(t.app, 'POST', '/auth/verify-email', { body: { token: vtoken } });
    expect(v.status).toBeLessThan(300);
    const me = await call(t.app, 'GET', '/me', { token: u.token });
    expect(me.body.emailVerified).toBe(true);

    const f = await call(t.app, 'POST', '/auth/forgot-password', { body: { email: 'reset@example.com' } });
    expect(f.status).toBeLessThan(300);
    // Unknown email gets the same answer (no account enumeration).
    const f2 = await call(t.app, 'POST', '/auth/forgot-password', { body: { email: 'nobody@example.com' } });
    expect(f2.status).toBe(f.status);
    const mail = t.mailer.to('reset@example.com').at(-1)!;
    const token = /#\/reset-password\/([A-Za-z0-9_-]+)/.exec(mail.text)![1];
    const r = await call(t.app, 'POST', '/auth/reset-password', { body: { token, password: 'brand new password' } });
    expect(r.status).toBeLessThan(300);
    const old = await call(t.app, 'POST', '/auth/login', { body: { email: 'reset@example.com', password: 'correct horse battery' } });
    expect(old.status).toBe(401);
    const neu = await call(t.app, 'POST', '/auth/login', { body: { email: 'reset@example.com', password: 'brand new password' } });
    expect(neu.status).toBe(200);
    const reuse = await call(t.app, 'POST', '/auth/reset-password', { body: { token, password: 'another password' } });
    expect(reuse.status).toBe(400);
  });

  it('lists enabled sign-in providers', async () => {
    const r = await call(t.app, 'GET', '/auth/providers');
    expect(r.status).toBe(200);
    expect(r.body.emailPassword).toBe(true);
    expect(r.body.oauth).toEqual([]);
  });
});

describe('desktop hand-off', () => {
  it('mints a one-time code for the signed-in user that the desktop app can exchange once', async () => {
    const anon = await call(t.app, 'POST', '/auth/handoff', { body: {} });
    expect(anon.status).toBe(401);
    const u = await registerUser(t.app, { email: 'handoff@example.com' });
    const r = await call(t.app, 'POST', '/auth/handoff', { token: u.token, body: {} });
    expect(r.status).toBe(200);
    expect(r.body.redirect).toBe(`prototyle://auth/callback?code=${encodeURIComponent(r.body.code)}`);
    const ex = await call(t.app, 'POST', '/auth/exchange', { body: { code: r.body.code } });
    expect(ex.status).toBe(200);
    expect(ex.body.user.email).toBe('handoff@example.com');
    const again = await call(t.app, 'POST', '/auth/exchange', { body: { code: r.body.code } });
    expect(again.status).toBe(401);
  });
});
