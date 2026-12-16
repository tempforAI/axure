import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, call, createTestApp, newProject, registerUser, teamWorkspace, type TestApp, type TestUser } from './helpers';

/** Minimal promise-based wrapper over Node's global WebSocket. */
class Ws {
  messages: any[] = [];
  private waiters: Array<{ pred: (m: any) => boolean; resolve: (m: any) => void }> = [];
  ws: WebSocket;
  closed: Promise<{ code: number }>;
  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      this.messages.push(m);
      for (const w of [...this.waiters]) {
        if (w.pred(m)) {
          this.waiters.splice(this.waiters.indexOf(w), 1);
          w.resolve(m);
        }
      }
    };
    this.closed = new Promise((resolve) => (this.ws.onclose = (e) => resolve({ code: e.code })));
  }
  open(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.ws.readyState === 1) return resolve();
      this.ws.onopen = () => resolve();
      this.ws.onerror = () => reject(new Error('ws error'));
    });
  }
  send(m: unknown) {
    this.ws.send(JSON.stringify(m));
  }
  /** Waits for a message (including ones already received after `from`). */
  next(pred: (m: any) => boolean, timeoutMs = 5000): Promise<any> {
    const seen = this.messages.find(pred);
    if (seen) {
      this.messages.splice(this.messages.indexOf(seen), 1);
      return Promise.resolve(seen);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for message; got ${JSON.stringify(this.messages)}`)), timeoutMs);
      this.waiters.push({
        pred,
        resolve: (m) => {
          clearTimeout(timer);
          this.messages.splice(this.messages.indexOf(m), 1);
          resolve(m);
        },
      });
    });
  }
  close() {
    this.ws.close();
  }
}

let t: TestApp;
let base: string;
let alice: TestUser;
let bob: TestUser;
let ws: string;
let projectId: string;
const sockets: Ws[] = [];

beforeAll(async () => {
  t = await createTestApp();
  const address = await t.app.listen({ port: 0, host: '127.0.0.1' });
  base = address.replace(/^http/, 'ws');
  alice = await registerUser(t.app, { name: 'Alice' });
  bob = await registerUser(t.app, { name: 'Bob' });
  ws = await teamWorkspace(t, alice, 'team');
  await addMember(t, alice, ws, bob, 'editor');
  const c = await call(t.app, 'POST', `/workspaces/${ws}/projects`, { token: alice.token, body: { project: newProject('Live') } });
  projectId = c.body.summary.id;
});
afterAll(() => {
  for (const s of sockets) s.close();
});

async function connect(token: string): Promise<Ws> {
  const s = new Ws(`${base}/api/v1/realtime?token=${encodeURIComponent(token)}`);
  sockets.push(s);
  await s.open();
  return s;
}

describe('realtime collaboration', () => {
  it('rejects connections without a valid token', async () => {
    const s = new Ws(`${base}/api/v1/realtime?token=bad`);
    sockets.push(s);
    const { code } = await s.closed;
    expect(code).toBeGreaterThanOrEqual(4000);
  });

  it('joins, broadcasts patches and presence between two clients', async () => {
    const a = await connect(alice.token);
    a.send({ type: 'join', projectId, revision: 1 });
    const ja = await a.next((m) => m.type === 'joined');
    expect(ja.revision).toBe(1);
    expect(ja.peers).toEqual([]);
    expect(ja.catchUp).toEqual({ patches: [] });

    const b = await connect(bob.token);
    b.send({ type: 'join', projectId, revision: 1 });
    const jb = await b.next((m) => m.type === 'joined');
    expect(jb.peers.map((p: any) => p.userId)).toEqual([alice.user.id]);
    // Alice learns about Bob.
    const pres = await a.next((m) => m.type === 'presence' && m.presence.userId === bob.user.id);
    expect(pres.presence.name).toBe('Bob');
    expect(pres.presence.color).toMatch(/^#/);
    expect(pres.presence.color).not.toBe(jb.peers[0].color);

    a.send({ type: 'patch', projectId, baseRevision: 1, opId: 'op-1', patches: [{ op: 'replace', path: ['name'], value: 'Renamed live' }] });
    const ack = await a.next((m) => m.type === 'ack');
    expect(ack).toMatchObject({ opId: 'op-1', revision: 2 });
    const patch = await b.next((m) => m.type === 'patch');
    expect(patch).toMatchObject({ projectId, revision: 2, userId: alice.user.id, fromClientId: ja.clientId });
    expect(patch.patches).toEqual([{ op: 'replace', path: ['name'], value: 'Renamed live' }]);
    // The sender does not get its own patch back.
    await new Promise((r) => setTimeout(r, 50));
    expect(a.messages.some((m) => m.type === 'patch')).toBe(false);

    // Persisted.
    const doc = await call(t.app, 'GET', `/projects/${projectId}`, { token: bob.token });
    expect(doc.body.project.name).toBe('Renamed live');
    expect(doc.body.summary.revision).toBe(2);

    // Cursor presence.
    b.send({ type: 'presence', projectId, presence: { pageId: 'p1', cursor: { x: 10, y: 20 }, selection: [] } });
    const cur = await a.next((m) => m.type === 'presence' && m.presence.cursor?.x === 10);
    expect(cur.presence.clientId).toBe(jb.clientId);

    // Ping/pong.
    a.send({ type: 'ping' });
    await a.next((m) => m.type === 'pong');

    // A client that joins late at revision 1 catches up with the missing patches.
    const c = await connect(bob.token);
    c.send({ type: 'join', projectId, revision: 1 });
    const jc = await c.next((m) => m.type === 'joined');
    expect(jc.revision).toBe(2);
    expect(jc.catchUp.patches).toEqual([{ op: 'replace', path: ['name'], value: 'Renamed live' }]);
    c.close();
    await a.next((m) => m.type === 'peer-left' && m.clientId === jc.clientId);

    // Bob leaves; Alice is told.
    b.send({ type: 'leave', projectId });
    await a.next((m) => m.type === 'peer-left' && m.clientId === jb.clientId);
  });

  it('sends full snapshots when an HTTP save replaces the document', async () => {
    const a = await connect(alice.token);
    a.send({ type: 'join', projectId, revision: 2 });
    await a.next((m) => m.type === 'joined');
    const doc = await call(t.app, 'GET', `/projects/${projectId}`, { token: bob.token });
    const save = await call(t.app, 'PUT', `/projects/${projectId}`, { token: bob.token, body: { project: { ...doc.body.project, name: 'Saved over HTTP' }, baseRevision: doc.body.summary.revision } });
    expect(save.status).toBe(200);
    const p = await a.next((m) => m.type === 'patch');
    expect(p.revision).toBe(save.body.revision);
    expect(p.patches[0]).toMatchObject({ op: 'replace', path: [] });
    expect(p.patches[0].value.name).toBe('Saved over HTTP');
  });

  it('rejects stale or invalid patches and viewers', async () => {
    const a = await connect(alice.token);
    a.send({ type: 'patch', projectId, baseRevision: 1, opId: 'x', patches: [] });
    expect((await a.next((m) => m.type === 'reject')).reason).toBe('not_joined');
    a.send({ type: 'join', projectId, revision: 0 });
    const j = await a.next((m) => m.type === 'joined');
    a.send({ type: 'patch', projectId, baseRevision: j.revision, opId: 'proto', patches: [{ op: 'add', path: ['__proto__', 'polluted'], value: 1 }] });
    const r = await a.next((m) => m.type === 'reject' && m.opId === 'proto');
    expect(r.reason).toBeTruthy();

    const viewer = await registerUser(t.app);
    await addMember(t, alice, ws, viewer, 'viewer');
    const v = await connect(viewer.token);
    v.send({ type: 'join', projectId, revision: j.revision });
    await v.next((m) => m.type === 'joined');
    v.send({ type: 'patch', projectId, baseRevision: j.revision, opId: 'v1', patches: [{ op: 'replace', path: ['name'], value: 'nope' }] });
    expect((await v.next((m) => m.type === 'reject')).reason).toBe('forbidden');
  });

  it('refuses to join projects the user cannot see', async () => {
    const stranger = await registerUser(t.app);
    const s = await connect(stranger.token);
    s.send({ type: 'join', projectId, revision: 0 });
    const m = await s.next((x) => x.type === 'error' || x.type === 'reject');
    expect(m).toBeTruthy();
  });
});
