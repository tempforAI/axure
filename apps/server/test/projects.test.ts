import { beforeAll, describe, expect, it } from 'vitest';
import { addMember, call, createTestApp, newProject, registerUser, teamWorkspace, type TestApp, type TestUser } from './helpers';

let t: TestApp;
let owner: TestUser;
beforeAll(async () => {
  t = await createTestApp();
  owner = await registerUser(t.app, { name: 'Owner' });
  await t.app.services.billing.forceSubscription(owner.workspaceId, { plan: 'pro', status: 'active', periodEnd: new Date(Date.now() + 30 * 86_400_000) });
});

describe('projects', () => {
  it('creates, lists, searches, reads and deletes projects', async () => {
    const a = await call(t.app, 'POST', `/workspaces/${owner.workspaceId}/projects`, { token: owner.token, body: { project: newProject('Checkout flow') } });
    expect(a.status).toBe(200);
    expect(a.body.summary.name).toBe('Checkout flow');
    expect(a.body.summary.revision).toBe(1);
    expect(a.body.summary.role).toBe('owner');
    expect(a.body.project.id).toBe(a.body.summary.id);
    await call(t.app, 'POST', `/workspaces/${owner.workspaceId}/projects`, { token: owner.token, body: { project: newProject('Onboarding') } });

    const list = await call(t.app, 'GET', `/workspaces/${owner.workspaceId}/projects`, { token: owner.token });
    expect(list.status).toBe(200);
    expect(list.body.items.length).toBe(2);
    const search = await call(t.app, 'GET', `/workspaces/${owner.workspaceId}/projects?q=checkout`, { token: owner.token });
    expect(search.body.items.map((p: any) => p.name)).toEqual(['Checkout flow']);

    const get = await call(t.app, 'GET', `/projects/${a.body.summary.id}`, { token: owner.token });
    expect(get.body.project.name).toBe('Checkout flow');

    // Strangers get 404, not 403 (no existence leak).
    const stranger = await registerUser(t.app);
    expect((await call(t.app, 'GET', `/projects/${a.body.summary.id}`, { token: stranger.token })).status).toBe(404);

    const del = await call(t.app, 'DELETE', `/projects/${a.body.summary.id}`, { token: owner.token });
    expect(del.status).toBe(204);
    expect((await call(t.app, 'GET', `/projects/${a.body.summary.id}`, { token: owner.token })).status).toBe(404);
  });

  it('paginates with a cursor', async () => {
    const u = await registerUser(t.app);
    await t.app.services.billing.forceSubscription(u.workspaceId, { plan: 'pro', status: 'active', periodEnd: new Date(Date.now() + 86_400_000 * 30) });
    for (let i = 0; i < 5; i++) await call(t.app, 'POST', `/workspaces/${u.workspaceId}/projects`, { token: u.token, body: { project: newProject(`P${i}`) } });
    const seen = new Set<string>();
    let cursor: string | null = null;
    let pages = 0;
    do {
      const r: any = await t.app.inject({ method: 'GET', url: `/api/v1/workspaces/${u.workspaceId}/projects?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, headers: { authorization: `Bearer ${u.token}` } });
      const body = JSON.parse(r.body);
      for (const p of body.items) seen.add(p.id);
      cursor = body.nextCursor;
      pages++;
    } while (cursor && pages < 10);
    expect(seen.size).toBe(5);
    expect(pages).toBeGreaterThanOrEqual(3);
  });

  it('saves with optimistic concurrency (409 revision_conflict)', async () => {
    const c = await call(t.app, 'POST', `/workspaces/${owner.workspaceId}/projects`, { token: owner.token, body: { project: newProject('Concurrency') } });
    const id = c.body.summary.id;
    const project = c.body.project;
    const s1 = await call(t.app, 'PUT', `/projects/${id}`, { token: owner.token, body: { project: { ...project, name: 'v2' }, baseRevision: 1 } });
    expect(s1.status).toBe(200);
    expect(s1.body.revision).toBe(2);
    const stale = await call(t.app, 'PUT', `/projects/${id}`, { token: owner.token, body: { project: { ...project, name: 'stale' }, baseRevision: 1 } });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('revision_conflict');
    expect(stale.body.error.details.revision).toBe(2);
    const got = await call(t.app, 'GET', `/projects/${id}`, { token: owner.token });
    expect(got.body.project.name).toBe('v2');
    expect(got.body.summary.name).toBe('v2');
  });

  it('enforces the free plan project limit with 402 plan_limit', async () => {
    const u = await registerUser(t.app);
    for (let i = 0; i < 3; i++) {
      const r = await call(t.app, 'POST', `/workspaces/${u.workspaceId}/projects`, { token: u.token, body: { project: newProject(`F${i}`) } });
      expect(r.status).toBe(200);
    }
    const over = await call(t.app, 'POST', `/workspaces/${u.workspaceId}/projects`, { token: u.token, body: { project: newProject('F4') } });
    expect(over.status).toBe(402);
    expect(over.body.error.code).toBe('plan_limit');
    // Upgrading lifts the limit.
    await t.app.services.billing.forceSubscription(u.workspaceId, { plan: 'pro', status: 'active', periodEnd: new Date(Date.now() + 86_400_000) });
    const ok = await call(t.app, 'POST', `/workspaces/${u.workspaceId}/projects`, { token: u.token, body: { project: newProject('F4') } });
    expect(ok.status).toBe(200);
  });

  it('renames, duplicates and keeps versions', async () => {
    const c = await call(t.app, 'POST', `/workspaces/${owner.workspaceId}/projects`, { token: owner.token, body: { project: newProject('Versioned') } });
    const id = c.body.summary.id;
    const meta = await call(t.app, 'PATCH', `/projects/${id}`, { token: owner.token, body: { name: 'Renamed', description: 'desc' } });
    expect(meta.body.name).toBe('Renamed');
    const v = await call(t.app, 'POST', `/projects/${id}/versions`, { token: owner.token, body: { label: 'Milestone 1' } });
    expect(v.status).toBe(200);
    expect(v.body.label).toBe('Milestone 1');
    expect(v.body.auto).toBe(false);
    const current = (await call(t.app, 'GET', `/projects/${id}`, { token: owner.token })).body;
    await call(t.app, 'PUT', `/projects/${id}`, { token: owner.token, body: { project: { ...current.project, name: 'Changed' }, baseRevision: current.summary.revision } });
    const versions = await call(t.app, 'GET', `/projects/${id}/versions`, { token: owner.token });
    expect(versions.body.some((x: any) => x.label === 'Milestone 1')).toBe(true);
    const one = await call(t.app, 'GET', `/projects/${id}/versions/${v.body.id}`, { token: owner.token });
    expect(one.body.project.name).toBe('Renamed');
    const restore = await call(t.app, 'POST', `/projects/${id}/versions/${v.body.id}/restore`, { token: owner.token });
    expect(restore.status).toBe(200);
    expect((await call(t.app, 'GET', `/projects/${id}`, { token: owner.token })).body.project.name).toBe('Renamed');

    const dup = await call(t.app, 'POST', `/projects/${id}/duplicate`, { token: owner.token });
    expect(dup.status).toBe(200);
    expect(dup.body.id).not.toBe(id);
    expect(dup.body.name).toMatch(/Renamed/);
  });

  it('applies workspace roles: viewers cannot save', async () => {
    const lead = await registerUser(t.app);
    const ws = await teamWorkspace(t, lead);
    const viewer = await registerUser(t.app);
    await addMember(t, lead, ws, viewer, 'viewer');
    const c = await call(t.app, 'POST', `/workspaces/${ws}/projects`, { token: lead.token, body: { project: newProject('Team') } });
    const id = c.body.summary.id;
    const read = await call(t.app, 'GET', `/projects/${id}`, { token: viewer.token });
    expect(read.status).toBe(200);
    expect(read.body.summary.role).toBe('viewer');
    const save = await call(t.app, 'PUT', `/projects/${id}`, { token: viewer.token, body: { project: c.body.project, baseRevision: 1 } });
    expect(save.status).toBe(403);
    const mention = await call(t.app, 'GET', `/projects/${id}/mentionable?q=`, { token: lead.token });
    expect(mention.body.map((m: any) => m.userId).sort()).toEqual([lead.user.id, viewer.user.id].sort());
  });
});
