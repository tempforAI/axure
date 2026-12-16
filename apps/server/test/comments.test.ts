import { beforeAll, describe, expect, it } from 'vitest';
import { parseMentions } from '../src/services/comments';
import { addMember, call, createTestApp, newProject, registerUser, teamWorkspace, type TestApp, type TestUser } from './helpers';

let t: TestApp;
let alice: TestUser;
let bob: TestUser;
let carol: TestUser;
let ws: string;
let projectId: string;
let pageId: string;

beforeAll(async () => {
  t = await createTestApp();
  alice = await registerUser(t.app, { name: 'Alice' });
  bob = await registerUser(t.app, { name: 'Bob' });
  carol = await registerUser(t.app, { name: 'Carol' });
  ws = await teamWorkspace(t, alice);
  await addMember(t, alice, ws, bob, 'editor');
  await addMember(t, alice, ws, carol, 'commenter');
  const p = newProject('Comments');
  pageId = Object.keys(p.pages)[0]!;
  projectId = (await call(t.app, 'POST', `/workspaces/${ws}/projects`, { token: alice.token, body: { project: p } })).body.summary.id;
  await t.app.services.notifications.flush();
});

const flush = () => t.app.services.notifications.flush();

describe('mentions parsing', () => {
  it('extracts @[Name](id) tokens', () => {
    expect(parseMentions('hi @[Bob Smith](abc123) and @[X](def456)')).toEqual(['abc123', 'def456']);
    expect(parseMentions('no mentions')).toEqual([]);
  });
});

describe('comments', () => {
  it('creates pins with sequential numbers, replies, mentions and notifications', async () => {
    t.mailer.sent = [];
    const c1 = await call(t.app, 'POST', `/projects/${projectId}/comments`, { token: alice.token, body: { pageId, x: 10, y: 20, body: `Please check @[Bob](${bob.user.id})` } });
    expect(c1.status).toBe(200);
    expect(c1.body).toMatchObject({ number: 1, mentions: [bob.user.id], authorId: alice.user.id, authorName: 'Alice', resolved: false });
    const c2 = await call(t.app, 'POST', `/projects/${projectId}/comments`, { token: carol.token, body: { pageId, x: 5, y: 5, body: 'Second pin' } });
    expect(c2.body.number).toBe(2);
    await flush();

    // Bob was mentioned: in-app notification + immediate email (default preference).
    const bn = await call(t.app, 'GET', '/notifications', { token: bob.token });
    const mention = bn.body.items.find((n: any) => n.event === 'comment.mentioned');
    expect(mention).toBeTruthy();
    expect(mention.actor.name).toBe('Alice');
    expect(mention.projectId).toBe(projectId);
    expect(bn.body.items.filter((n: any) => n.event === 'comment.created' && n.actor.id === alice.user.id)).toHaveLength(0);
    expect(t.mailer.to(bob.user.email).some((m) => /mentioned you/.test(m.subject))).toBe(true);
    // Carol gets the plain "commented" notification for Alice's comment; Alice does not get her own.
    const cn = await call(t.app, 'GET', '/notifications', { token: carol.token });
    expect(cn.body.items.some((n: any) => n.event === 'comment.created' && n.actor.id === alice.user.id)).toBe(true);
    const an = await call(t.app, 'GET', '/notifications', { token: alice.token });
    expect(an.body.items.some((n: any) => n.actor?.id === alice.user.id && n.event.startsWith('comment.'))).toBe(false);

    // Reply notifies the thread participants.
    const reply = await call(t.app, 'POST', `/projects/${projectId}/comments`, { token: bob.token, body: { pageId, parentId: c1.body.id, body: 'On it' } });
    expect(reply.status).toBe(200);
    expect(reply.body.number).toBeNull();
    expect(reply.body.parentId).toBe(c1.body.id);
    await flush();
    const an2 = await call(t.app, 'GET', '/notifications', { token: alice.token });
    expect(an2.body.items.some((n: any) => n.event === 'comment.replied')).toBe(true);
    expect(an2.body.unread).toBeGreaterThan(0);

    // Mark read.
    await call(t.app, 'POST', '/notifications/read', { token: alice.token, body: { all: true } });
    expect((await call(t.app, 'GET', '/notifications', { token: alice.token })).body.unread).toBe(0);

    // List, filter, react, resolve, edit, delete.
    const list = await call(t.app, 'GET', `/projects/${projectId}/comments?pageId=${pageId}`, { token: carol.token });
    expect(list.body.length).toBe(3);
    const react = await call(t.app, 'POST', `/comments/${c1.body.id}/reactions`, { token: carol.token, body: { emoji: '👍' } });
    expect(react.body.reactions['👍']).toEqual([carol.user.id]);
    const unreact = await call(t.app, 'POST', `/comments/${c1.body.id}/reactions`, { token: carol.token, body: { emoji: '👍' } });
    expect(unreact.body.reactions['👍'] ?? []).toEqual([]);
    const res = await call(t.app, 'POST', `/comments/${c1.body.id}/resolve`, { token: bob.token, body: { resolved: true } });
    expect(res.body.resolved).toBe(true);
    expect(res.body.resolvedBy).toBe(bob.user.id);
    const unresolved = await call(t.app, 'GET', `/projects/${projectId}/comments?resolved=false`, { token: alice.token });
    expect(unresolved.body.map((c: any) => c.id)).not.toContain(c1.body.id);
    // Only the author edits.
    expect((await call(t.app, 'PATCH', `/comments/${c2.body.id}`, { token: bob.token, body: { body: 'hijack' } })).status).toBe(403);
    const edit = await call(t.app, 'PATCH', `/comments/${c2.body.id}`, { token: carol.token, body: { body: 'Edited' } });
    expect(edit.body.body).toBe('Edited');
    expect((await call(t.app, 'DELETE', `/comments/${c2.body.id}`, { token: carol.token })).status).toBe(204);
  });

  it('ignores mentions of people outside the workspace', async () => {
    const outsider = await registerUser(t.app);
    const c = await call(t.app, 'POST', `/projects/${projectId}/comments`, { token: alice.token, body: { pageId, body: `hey @[X](${outsider.user.id})` } });
    expect(c.body.mentions).toEqual([]);
    await flush();
    const n = await call(t.app, 'GET', '/notifications', { token: outsider.token });
    expect(n.body.items).toHaveLength(0);
  });

  it('respects notification preferences', async () => {
    const prefs = (await call(t.app, 'GET', '/notifications/preferences', { token: bob.token })).body;
    expect(prefs.events['comment.mentioned']).toEqual({ inApp: true, email: true });
    prefs.events['comment.mentioned'] = { inApp: false, email: false };
    const put = await call(t.app, 'PUT', '/notifications/preferences', { token: bob.token, body: prefs });
    expect(put.status).toBe(200);
    t.mailer.sent = [];
    const before = (await call(t.app, 'GET', '/notifications', { token: bob.token })).body.items.length;
    await call(t.app, 'POST', `/projects/${projectId}/comments`, { token: alice.token, body: { pageId, body: `again @[Bob](${bob.user.id})` } });
    await flush();
    const after = (await call(t.app, 'GET', '/notifications', { token: bob.token })).body.items.length;
    expect(after).toBe(before);
    expect(t.mailer.to(bob.user.email)).toHaveLength(0);
  });

  it('accepts guest comments on public shares (name required)', async () => {
    const share = await call(t.app, 'POST', `/projects/${projectId}/shares`, { token: alice.token, body: { access: 'public', allowComments: true } });
    const slug = share.body.slug;
    const noName = await call(t.app, 'POST', `/public/shares/${slug}/comments`, { body: { pageId, x: 1, y: 1, body: 'hello' } });
    expect(noName.status).toBe(400);
    const g = await call(t.app, 'POST', `/public/shares/${slug}/comments`, { body: { pageId, x: 1, y: 1, body: 'hello', guestName: 'Visitor' } });
    expect(g.status).toBe(200);
    expect(g.body).toMatchObject({ authorId: null, authorName: 'Visitor', shareId: share.body.id });
    const list = await call(t.app, 'GET', `/public/shares/${slug}/comments`);
    expect(list.body.some((c: any) => c.id === g.body.id)).toBe(true);
    await flush();
    const n = await call(t.app, 'GET', '/notifications', { token: alice.token });
    expect(n.body.items.some((x: any) => x.event === 'comment.created' && x.actor?.name === 'Visitor')).toBe(true);

    const off = await call(t.app, 'POST', `/projects/${projectId}/shares`, { token: alice.token, body: { access: 'public', allowComments: false } });
    const denied = await call(t.app, 'POST', `/public/shares/${off.body.slug}/comments`, { body: { pageId, body: 'x', guestName: 'V' } });
    expect(denied.status).toBe(403);
  });

  it('lets viewers read but not comment', async () => {
    const viewer = await registerUser(t.app);
    await addMember(t, alice, ws, viewer, 'viewer');
    expect((await call(t.app, 'GET', `/projects/${projectId}/comments`, { token: viewer.token })).status).toBe(200);
    expect((await call(t.app, 'POST', `/projects/${projectId}/comments`, { token: viewer.token, body: { pageId, body: 'x' } })).status).toBe(403);
  });
});
