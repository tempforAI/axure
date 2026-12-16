import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { addMember, call, createTestApp, json, registerUser, teamWorkspace, type TestApp, type TestUser } from './helpers';

let t: TestApp;
let owner: TestUser;

beforeAll(async () => {
  t = await createTestApp();
  owner = await registerUser(t.app, { name: 'Owner' });
});

describe('workspaces and members', () => {
  it('creates team workspaces, invites members and manages roles', async () => {
    const ws = await teamWorkspace(t, owner, 'team', 3);
    const got = await call(t.app, 'GET', `/workspaces/${ws}`, { token: owner.token });
    expect(got.body).toMatchObject({ kind: 'team', plan: 'team', role: 'owner' });

    const ed = await registerUser(t.app, { name: 'Editor' });
    await addMember(t, owner, ws, ed, 'editor');
    const members = await call(t.app, 'GET', `/workspaces/${ws}/members`, { token: ed.token });
    expect(members.body.map((m: any) => m.role).sort()).toEqual(['editor', 'owner']);

    // Editors cannot manage members.
    expect((await call(t.app, 'POST', `/workspaces/${ws}/invitations`, { token: ed.token, body: { emails: ['x@example.com'], role: 'viewer' } })).status).toBe(403);
    const upd = await call(t.app, 'PATCH', `/workspaces/${ws}/members/${ed.user.id}`, { token: owner.token, body: { role: 'admin' } });
    expect(upd.body.role).toBe('admin');

    // Invitation acceptance requires the invited email.
    await call(t.app, 'POST', `/workspaces/${ws}/invitations`, { token: owner.token, body: { emails: ['someone@example.com'], role: 'viewer' } });
    const token = /#\/invite\/([A-Za-z0-9_-]+)/.exec(t.mailer.to('someone@example.com').at(-1)!.text)![1];
    const wrong = await registerUser(t.app);
    expect((await call(t.app, 'POST', `/invitations/${token}/accept`, { token: wrong.token })).status).toBe(403);
    const invites = await call(t.app, 'GET', `/workspaces/${ws}/invitations`, { token: owner.token });
    expect(invites.body).toHaveLength(1);
    expect((await call(t.app, 'DELETE', `/workspaces/${ws}/invitations/${invites.body[0].id}`, { token: owner.token })).status).toBe(204);

    // Seats: 3 paid seats, owner + admin used; one more editor fits, the next does not.
    const e2 = await registerUser(t.app);
    await addMember(t, owner, ws, e2, 'editor');
    const full = await call(t.app, 'POST', `/workspaces/${ws}/invitations`, { token: owner.token, body: { emails: ['fourth@example.com'], role: 'editor' } });
    expect(full.status).toBe(402);
    // Viewers do not use seats.
    const viewerInvite = await call(t.app, 'POST', `/workspaces/${ws}/invitations`, { token: owner.token, body: { emails: ['viewer@example.com'], role: 'viewer' } });
    expect(viewerInvite.status).toBe(200);

    // Members can leave; the owner cannot be removed.
    expect((await call(t.app, 'DELETE', `/workspaces/${ws}/members/${e2.user.id}`, { token: e2.token })).status).toBe(204);
    expect((await call(t.app, 'DELETE', `/workspaces/${ws}/members/${owner.user.id}`, { token: ed.token })).status).toBeGreaterThanOrEqual(400);
  });

  it('limits free team workspaces and protects personal workspaces', async () => {
    const ws = await teamWorkspace(t, owner, 'free');
    const a = await registerUser(t.app);
    await addMember(t, owner, ws, a, 'editor');
    const r = await call(t.app, 'POST', `/workspaces/${ws}/invitations`, { token: owner.token, body: { emails: ['more@example.com'], role: 'editor' } });
    expect(r.status).toBe(402);
    expect(r.body.error.code).toBe('plan_limit');
    expect((await call(t.app, 'DELETE', `/workspaces/${owner.workspaceId}`, { token: owner.token })).status).toBe(400);
    const renamed = await call(t.app, 'PATCH', `/workspaces/${ws}`, { token: owner.token, body: { name: 'Renamed', slug: 'renamed-team' } });
    expect(renamed.body).toMatchObject({ name: 'Renamed', slug: 'renamed-team' });
    expect((await call(t.app, 'DELETE', `/workspaces/${ws}`, { token: owner.token })).status).toBe(204);
  });
});

describe('enterprise SSO (OIDC) with JIT provisioning', () => {
  it('routes corporate emails to the IdP, provisions members and enforces SSO', async () => {
    const admin = await registerUser(t.app, { email: 'admin@corp.example', name: 'Admin' });
    const ws = await teamWorkspace(t, admin, 'enterprise', 50);
    const cfg = { enabled: true, type: 'oidc', domains: ['corp.example'], enforce: true, defaultRole: 'editor', oidc: { issuer: 'https://idp.corp.example', clientId: 'proto-client', clientSecret: 'idp-secret' } };

    // Domain ownership: the admin's email must be verified first.
    const unverified = await call(t.app, 'PUT', `/workspaces/${ws}/sso`, { token: admin.token, body: cfg });
    expect(unverified.status).toBe(400);
    expect(unverified.body.error.code).toBe('sso_domain_unverified');
    await t.db.exec('UPDATE users SET email_verified = true WHERE id = $1', [admin.user.id]);
    const saved = await call(t.app, 'PUT', `/workspaces/${ws}/sso`, { token: admin.token, body: cfg });
    expect(saved.status).toBe(200);
    expect(saved.body.oidc.clientSecret).not.toBe('idp-secret');
    expect(saved.body.serviceProvider.oidcRedirectUri).toBe('http://api.test/api/v1/auth/sso/oidc/callback');
    // Public mail domains cannot be claimed.
    expect((await call(t.app, 'PUT', `/workspaces/${ws}/sso`, { token: admin.token, body: { ...cfg, domains: ['gmail.com'] } })).status).toBe(400);

    const lookup = await call(t.app, 'GET', '/auth/sso/lookup?email=new.hire@corp.example');
    expect(lookup.body.sso).toBe(true);

    const kp = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(kp.publicKey)), kid: 'idp1', alg: 'RS256' };
    t.fetch.on('GET', 'https://idp.corp.example/.well-known/openid-configuration', () =>
      json({ issuer: 'https://idp.corp.example', authorization_endpoint: 'https://idp.corp.example/authorize', token_endpoint: 'https://idp.corp.example/token', jwks_uri: 'https://idp.corp.example/jwks' }),
    );
    t.fetch.on('GET', 'https://idp.corp.example/jwks', () => json({ keys: [jwk] }));

    const start = await t.app.inject({ method: 'GET', url: `/api/v1/auth/sso/start?q=${encodeURIComponent('new.hire@corp.example')}&redirect=${encodeURIComponent('prototyle://auth')}` });
    expect(start.statusCode).toBe(302);
    const loc = new URL(String(start.headers.location));
    expect(loc.origin + loc.pathname).toBe('https://idp.corp.example/authorize');
    expect(loc.searchParams.get('login_hint')).toBe('new.hire@corp.example');
    const cookie = String(start.headers['set-cookie']).split(';')[0]!;

    const idToken = await new SignJWT({ email: 'new.hire@corp.example', name: 'New Hire', nonce: loc.searchParams.get('nonce') })
      .setProtectedHeader({ alg: 'RS256', kid: 'idp1' })
      .setIssuer('https://idp.corp.example')
      .setAudience('proto-client')
      .setSubject('emp-001')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(kp.privateKey);
    t.fetch.on('POST', 'https://idp.corp.example/token', ({ body }) => {
      const p = new URLSearchParams(body);
      expect(p.get('client_secret')).toBe('idp-secret');
      expect(p.get('code_verifier')).toBeTruthy();
      return json({ id_token: idToken });
    });
    const cb = await t.app.inject({ method: 'GET', url: `/api/v1/auth/sso/oidc/callback?code=c1&state=${loc.searchParams.get('state')}`, headers: { cookie } });
    expect(cb.statusCode).toBe(302);
    const back = String(cb.headers.location);
    expect(back.startsWith('prototyle://auth')).toBe(true);
    const code = new URL(back).searchParams.get('code');
    const auth = await call(t.app, 'POST', '/auth/exchange', { body: { code } });
    expect(auth.status).toBe(200);
    expect(auth.body.user.email).toBe('new.hire@corp.example');
    const member = (await call(t.app, 'GET', `/workspaces/${ws}/members`, { token: admin.token })).body.find((m: any) => m.userId === auth.body.user.id);
    expect(member.role).toBe('editor');

    // Enforced SSO blocks password login for the domain.
    const reg = await call(t.app, 'POST', '/auth/register', { body: { email: 'legacy@corp.example', password: 'correct horse battery', name: 'L' } });
    expect(reg.status).toBe(403);
    expect(reg.body.error.code).toBe('sso_required');
    const login = await call(t.app, 'POST', '/auth/login', { body: { email: 'admin@corp.example', password: 'correct horse battery' } });
    expect(login.status).toBe(403);
    expect(login.body.error.code).toBe('sso_required');

    // SAML SP metadata is served for IdP setup.
    const md = await t.app.inject({ method: 'GET', url: `/api/v1/auth/sso/saml/${ws}/metadata` });
    expect(md.statusCode).toBe(200);
    expect(md.body).toContain(`http://api.test/api/v1/auth/sso/saml/${ws}/acs`);

    // Audit log captured the configuration change and the provisioning.
    const logs = await call(t.app, 'GET', `/workspaces/${ws}/audit-logs?action=sso`, { token: admin.token });
    expect(logs.body.items.map((l: any) => l.action)).toEqual(expect.arrayContaining(['sso.update', 'sso.jit_provision']));
  });
});
