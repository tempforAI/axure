import { beforeAll, describe, expect, it } from 'vitest';
import { addMember, call, createTestApp, newProject, registerUser, teamWorkspace, type TestApp, type TestUser } from './helpers';

let t: TestApp;
let free: TestUser;
let pro: TestUser;

async function project(u: TestUser, name = 'Shared') {
  const r = await call(t.app, 'POST', `/workspaces/${u.workspaceId}/projects`, { token: u.token, body: { project: newProject(name) } });
  return r.body;
}

beforeAll(async () => {
  t = await createTestApp();
  free = await registerUser(t.app);
  pro = await registerUser(t.app);
  await t.app.services.billing.forceSubscription(pro.workspaceId, { plan: 'pro', status: 'active', periodEnd: new Date(Date.now() + 30 * 86_400_000) });
});

describe('shares', () => {
  it('publishes a public snapshot with a watermark on the free plan', async () => {
    const p = await project(free);
    const s = await call(t.app, 'POST', `/projects/${p.summary.id}/shares`, { token: free.token, body: { access: 'public' } });
    expect(s.status).toBe(200);
    expect(s.body.url).toBe(`http://app.test/#/s/${s.body.slug}`);
    expect(s.body.publishedRevision).toBe(1);
    expect(s.body.hasPassword).toBe(false);

    const info = await call(t.app, 'GET', `/public/shares/${s.body.slug}`);
    expect(info.status).toBe(200);
    expect(info.body).toMatchObject({ needsPassword: false, needsLogin: false, expired: false, watermark: true, projectName: 'Shared' });

    // The snapshot does not follow later edits until republished.
    await call(t.app, 'PUT', `/projects/${p.summary.id}`, { token: free.token, body: { project: { ...p.project, name: 'Edited' }, baseRevision: 1 } });
    const proto = await call(t.app, 'GET', `/public/shares/${s.body.slug}/prototype`);
    expect(proto.status).toBe(200);
    expect(proto.body.project.name).toBe('Shared');
    const re = await call(t.app, 'PATCH', `/shares/${s.body.id}`, { token: free.token, body: { republish: true } });
    expect(re.body.publishedRevision).toBe(2);
    const proto2 = await call(t.app, 'GET', `/public/shares/${s.body.slug}/prototype`);
    expect(proto2.body.project.name).toBe('Edited');
    const list = await call(t.app, 'GET', `/projects/${p.summary.id}/shares`, { token: free.token });
    expect(list.body[0].views).toBe(2);
  });

  it('gates password and expiry on the plan (402)', async () => {
    const p = await project(free, 'Gated');
    const pw = await call(t.app, 'POST', `/projects/${p.summary.id}/shares`, { token: free.token, body: { access: 'public', password: 'secret123' } });
    expect(pw.status).toBe(402);
    const exp = await call(t.app, 'POST', `/projects/${p.summary.id}/shares`, { token: free.token, body: { access: 'public', expiresAt: new Date(Date.now() + 86_400_000).toISOString() } });
    expect(exp.status).toBe(402);
  });

  it('protects shares with a password and issues share tokens', async () => {
    const p = await project(pro, 'Secret');
    const s = await call(t.app, 'POST', `/projects/${p.summary.id}/shares`, { token: pro.token, body: { access: 'public', password: 'hunter22', showNotes: false } });
    expect(s.status).toBe(200);
    expect(s.body.hasPassword).toBe(true);
    const info = await call(t.app, 'GET', `/public/shares/${s.body.slug}`);
    expect(info.body.needsPassword).toBe(true);
    expect(info.body.watermark).toBe(false);
    const locked = await call(t.app, 'GET', `/public/shares/${s.body.slug}/prototype`);
    expect(locked.status).toBe(401);
    expect(locked.body.error.code).toBe('password_required');
    const wrong = await call(t.app, 'POST', `/public/shares/${s.body.slug}/unlock`, { body: { password: 'nope' } });
    expect(wrong.status).toBe(403);
    const ok = await call(t.app, 'POST', `/public/shares/${s.body.slug}/unlock`, { body: { password: 'hunter22' } });
    expect(ok.status).toBe(200);
    const proto = await call(t.app, 'GET', `/public/shares/${s.body.slug}/prototype`, { headers: { 'x-share-token': ok.body.shareToken } });
    expect(proto.status).toBe(200);
    expect(proto.body.info.watermark).toBe(false);
    // The owner sees it without a password.
    expect((await call(t.app, 'GET', `/public/shares/${s.body.slug}/prototype`, { token: pro.token })).status).toBe(200);

    // Changing the password invalidates earlier share tokens.
    await call(t.app, 'PATCH', `/shares/${s.body.id}`, { token: pro.token, body: { password: 'another-pass' } });
    const stale = await call(t.app, 'GET', `/public/shares/${s.body.slug}/prototype`, { headers: { 'x-share-token': ok.body.shareToken } });
    expect(stale.status).toBe(401);
  });

  it('expires shares', async () => {
    const p = await project(pro, 'Expiring');
    const s = await call(t.app, 'POST', `/projects/${p.summary.id}/shares`, { token: pro.token, body: { access: 'public', expiresAt: new Date(Date.now() + 60_000).toISOString() } });
    expect((await call(t.app, 'GET', `/public/shares/${s.body.slug}/prototype`)).status).toBe(200);
    t.now.value = new Date(Date.now() + 120_000);
    try {
      const gone = await call(t.app, 'GET', `/public/shares/${s.body.slug}/prototype`);
      expect(gone.status).toBe(410);
      expect(gone.body.error.code).toBe('share_expired');
      expect((await call(t.app, 'GET', `/public/shares/${s.body.slug}`)).body.expired).toBe(true);
    } finally {
      t.now.value = null;
    }
  });

  it('restricts workspace and invited shares', async () => {
    const lead = await registerUser(t.app);
    const ws = await teamWorkspace(t, lead);
    const member = await registerUser(t.app);
    await addMember(t, lead, ws, member, 'viewer');
    const outsider = await registerUser(t.app);
    const guest = await registerUser(t.app);
    const c = await call(t.app, 'POST', `/workspaces/${ws}/projects`, { token: lead.token, body: { project: newProject('Internal') } });
    const wsShare = await call(t.app, 'POST', `/projects/${c.body.summary.id}/shares`, { token: lead.token, body: { access: 'workspace' } });
    const url = `/public/shares/${wsShare.body.slug}/prototype`;
    expect((await call(t.app, 'GET', url)).status).toBe(401);
    expect((await call(t.app, 'GET', url, { token: outsider.token })).status).toBe(403);
    expect((await call(t.app, 'GET', url, { token: member.token })).status).toBe(200);

    const inv = await call(t.app, 'POST', `/projects/${c.body.summary.id}/shares`, { token: lead.token, body: { access: 'invited', invitedEmails: [guest.user.email] } });
    const url2 = `/public/shares/${inv.body.slug}/prototype`;
    // Only a verified email proves the invitee owns that address.
    expect((await call(t.app, 'GET', url2, { token: guest.token })).status).toBe(403);
    await t.db.exec('UPDATE users SET email_verified = true WHERE id = $1', [guest.user.id]);
    expect((await call(t.app, 'GET', url2, { token: guest.token })).status).toBe(200);
    expect((await call(t.app, 'GET', url2, { token: outsider.token })).status).toBe(403);
  });

  it('deletes shares', async () => {
    const p = await project(pro, 'Temp');
    const s = await call(t.app, 'POST', `/projects/${p.summary.id}/shares`, { token: pro.token, body: { access: 'public' } });
    expect((await call(t.app, 'DELETE', `/shares/${s.body.id}`, { token: pro.token })).status).toBe(204);
    expect((await call(t.app, 'GET', `/public/shares/${s.body.slug}`)).status).toBe(404);
  });
});
