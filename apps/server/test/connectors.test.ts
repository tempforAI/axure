import { createHmac } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertSafeUrl, isPrivateAddress, UnsafeUrlError } from '../src/lib/ssrf';
import { buildRequest, checkResponse, dingtalkSign, feishuSign, webhookSignature } from '../src/services/connectors/payloads';
import type { EventMessage } from '../src/services/notifications';
import { call, createTestApp, newProject, registerUser, teamWorkspace, stubResolver, type TestApp, type TestUser } from './helpers';

const msg: EventMessage = {
  id: 'evt_1',
  event: 'comment.created',
  title: 'Alice commented on Checkout',
  body: 'Looks good <b>',
  link: 'https://app.example.com/#/projects/p1',
  workspaceId: 'w1',
  workspaceName: 'Acme',
  projectId: 'p1',
  projectName: 'Checkout',
  actorName: 'Alice',
  createdAt: '2026-01-01T00:00:00.000Z',
};
const NOW = new Date('2026-01-01T00:00:10.000Z');

describe('connector signatures and payloads', () => {
  it('signs Feishu bots as base64(HMAC(key=ts\\nsecret, ""))', () => {
    const expected = createHmac('sha256', '1767225610\nfs-secret').update(Buffer.alloc(0)).digest('base64');
    expect(feishuSign('1767225610', 'fs-secret')).toBe(expected);
    const req = buildRequest('feishu', { webhookUrl: 'https://open.feishu.cn/open-apis/bot/v2/hook/abc', secret: 'fs-secret' }, msg, NOW);
    const body = JSON.parse(req.body);
    expect(body.timestamp).toBe('1767225610');
    expect(body.sign).toBe(expected);
    expect(body.msg_type).toBe('interactive');
    expect(JSON.stringify(body.card)).toContain('Alice commented on Checkout');
    expect(JSON.stringify(body.card)).toContain(msg.link);
  });

  it('signs DingTalk robots in the query string (ms timestamp, url-encoded base64)', () => {
    const ts = String(NOW.getTime());
    const raw = createHmac('sha256', 'dt-secret').update(`${ts}\ndt-secret`).digest('base64');
    expect(dingtalkSign(ts, 'dt-secret')).toBe(encodeURIComponent(raw));
    const req = buildRequest('dingtalk', { webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=tok', secret: 'dt-secret' }, msg, NOW);
    const u = new URL(req.url);
    expect(u.searchParams.get('access_token')).toBe('tok');
    expect(u.searchParams.get('timestamp')).toBe(ts);
    expect(u.searchParams.get('sign')).toBe(raw);
    const body = JSON.parse(req.body);
    expect(body.msgtype).toBe('actionCard');
    expect(body.actionCard.singleURL).toBe(msg.link);
  });

  it('signs generic webhooks with X-Prototyle-Signature: sha256=hex(HMAC(ts.body))', () => {
    const req = buildRequest('webhook', { webhookUrl: 'https://hooks.example.com/in', secret: 'wh-secret', headers: { 'X-Custom': 'yes', 'X-Prototyle-Signature': 'spoof' } }, msg, NOW);
    const ts = req.headers['x-prototyle-timestamp']!;
    expect(ts).toBe('1767225610');
    const expected = `sha256=${createHmac('sha256', 'wh-secret').update(`${ts}.${req.body}`).digest('hex')}`;
    expect(req.headers['x-prototyle-signature']).toBe(expected);
    expect(webhookSignature(ts, req.body, 'wh-secret')).toBe(expected);
    expect(req.headers['x-prototyle-event']).toBe('comment.created');
    expect(req.headers['X-Custom']).toBe('yes');
    expect(Object.values(req.headers)).not.toContain('spoof');
    expect(JSON.parse(req.body)).toMatchObject({ id: 'evt_1', event: 'comment.created', project: { id: 'p1', name: 'Checkout' } });
  });

  it('builds WeCom, Slack and Teams payloads and escapes Slack text', () => {
    expect(JSON.parse(buildRequest('wecom', { webhookUrl: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=k' }, msg, NOW).body).msgtype).toBe('markdown');
    const slack = JSON.parse(buildRequest('slack', { webhookUrl: 'https://hooks.slack.com/services/x' }, msg, NOW).body);
    expect(slack.text).toBe(msg.title);
    expect(JSON.stringify(slack.blocks)).toContain('Looks good &lt;b&gt;');
    const teams = JSON.parse(buildRequest('teams', { webhookUrl: 'https://example.webhook.office.com/x' }, msg, NOW).body);
    expect(JSON.stringify(teams)).toContain(msg.title);
  });

  it('reads provider error codes from 200 responses', () => {
    expect(checkResponse('feishu', 200, '{"code":0}')).toBeNull();
    expect(checkResponse('feishu', 200, '{"code":19021,"msg":"sign match fail"}')).toMatch(/19021/);
    expect(checkResponse('dingtalk', 200, '{"errcode":310000,"errmsg":"sign not match"}')).toMatch(/310000/);
    expect(checkResponse('webhook', 500, 'boom')).toMatch(/500/);
  });
});

describe('SSRF guard', () => {
  it('classifies private and reserved addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '::1', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1'])
      expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ['93.184.216.34', '8.8.8.8', '2606:4700::1111']) expect(isPrivateAddress(ip), ip).toBe(false);
  });

  it('rejects unsafe URLs', async () => {
    const resolver = stubResolver({ 'internal.example.com': ['10.0.0.5'], 'rebind.example.com': ['93.184.216.34', '127.0.0.1'] });
    for (const url of ['http://hooks.example.com/x', 'https://127.0.0.1/x', 'https://[::1]/x', 'https://localhost/x', 'https://metadata.google.internal/x', 'https://user:pass@hooks.example.com/', 'https://internal.example.com/x', 'https://rebind.example.com/x', 'ftp://x.example.com/', 'https://2130706433/x'])
      await expect(assertSafeUrl(url, { resolver }), url).rejects.toBeInstanceOf(UnsafeUrlError);
    await expect(assertSafeUrl('https://hooks.example.com/x', { resolver })).resolves.toBeInstanceOf(URL);
    await expect(assertSafeUrl('http://hooks.example.com/x', { resolver, allowHttp: true })).resolves.toBeInstanceOf(URL);
  });
});

describe('connectors API', () => {
  let t: TestApp;
  let owner: TestUser;
  let ws: string;
  let projectId: string;
  let pageId: string;

  beforeAll(async () => {
    t = await createTestApp();
    owner = await registerUser(t.app, { name: 'Owner' });
    ws = await teamWorkspace(t, owner, 'team');
    const p = newProject('Hooked');
    pageId = Object.keys(p.pages)[0]!;
    projectId = (await call(t.app, 'POST', `/workspaces/${ws}/projects`, { token: owner.token, body: { project: p } })).body.summary.id;
    await t.app.services.notifications.flush();
  });
  beforeEach(() => {
    t.hooks.requests = [];
    t.hooks.respond = () => ({ status: 200, body: '{"code":0,"errcode":0}' });
  });

  const create = (body: unknown, workspaceId = ws, token = owner.token) => call(t.app, 'POST', `/workspaces/${workspaceId}/connectors`, { token, body });

  it('requires a plan with connectors (402)', async () => {
    const r = await create({ type: 'feishu', name: 'F', config: { webhookUrl: 'https://open.feishu.cn/open-apis/bot/v2/hook/x' }, events: ['comment.created'] }, owner.workspaceId);
    expect(r.status).toBe(402);
    expect(r.body.error.code).toBe('plan_limit');
  });

  it('rejects unsafe and mismatched webhook URLs', async () => {
    const internal = await create({ type: 'webhook', name: 'W', config: { webhookUrl: 'https://internal.example.com/hook' }, events: ['comment.created'] });
    expect(internal.status).toBe(400);
    expect(internal.body.error.code).toBe('unsafe_url');
    const loopback = await create({ type: 'webhook', name: 'W', config: { webhookUrl: 'https://127.0.0.1/hook' }, events: ['comment.created'] });
    expect(loopback.body.error.code).toBe('unsafe_url');
    const plain = await create({ type: 'webhook', name: 'W', config: { webhookUrl: 'http://hooks.example.com/hook' }, events: ['comment.created'] });
    expect(plain.body.error.code).toBe('unsafe_url');
    const wrongHost = await create({ type: 'feishu', name: 'F', config: { webhookUrl: 'https://hooks.example.com/hook' }, events: ['comment.created'] });
    expect(wrongHost.status).toBe(400);
    expect(wrongHost.body.error.code).toBe('invalid_connector');
  });

  it('delivers signed Feishu, DingTalk and webhook messages when events happen, and masks secrets', async () => {
    const f = await create({ type: 'feishu', name: 'Feishu', config: { webhookUrl: 'https://open.feishu.cn/open-apis/bot/v2/hook/abc', secret: 'fs-secret' }, events: ['comment.created'] });
    expect(f.status).toBe(200);
    expect(f.body.config.secret).toBe('••••••••');
    const d = await create({ type: 'dingtalk', name: 'DingTalk', config: { webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=t', secret: 'dt-secret' }, events: ['comment.created'] });
    const w = await create({ type: 'webhook', name: 'Hook', config: { webhookUrl: 'https://hooks.example.com/in', secret: 'wh-secret' }, events: ['comment.created'], projectIds: [projectId] });
    const other = await create({ type: 'webhook', name: 'Other project', config: { webhookUrl: 'https://hooks.example.com/other' }, events: ['comment.created'], projectIds: ['someone-else'] });
    expect(d.status).toBe(200);
    expect(w.status).toBe(200);
    expect(other.status).toBe(200);
    const list = await call(t.app, 'GET', `/workspaces/${ws}/connectors`, { token: owner.token });
    expect(list.body.every((c: any) => !c.config.secret || c.config.secret === '••••••••')).toBe(true);

    await call(t.app, 'POST', `/projects/${projectId}/comments`, { token: owner.token, body: { pageId, body: 'Ship it' } });
    await t.app.services.notifications.flush();

    const urls = t.hooks.requests.map((r) => new URL(r.url).host).sort();
    expect(urls).toEqual(['hooks.example.com', 'oapi.dingtalk.com', 'open.feishu.cn']);

    const fr = t.hooks.requests.find((r) => r.url.includes('feishu'))!;
    const fb = JSON.parse(fr.body!);
    expect(fb.sign).toBe(feishuSign(fb.timestamp, 'fs-secret'));

    const dr = new URL(t.hooks.requests.find((r) => r.url.includes('dingtalk'))!.url);
    expect(encodeURIComponent(dr.searchParams.get('sign')!)).toBe(dingtalkSign(dr.searchParams.get('timestamp')!, 'dt-secret'));

    const wr = t.hooks.requests.find((r) => r.url.includes('hooks.example.com'))!;
    expect(wr.headers!['x-prototyle-signature']).toBe(webhookSignature(wr.headers!['x-prototyle-timestamp']!, wr.body!, 'wh-secret'));
    expect(JSON.parse(wr.body!).event).toBe('comment.created');

    const deliveries = await call(t.app, 'GET', `/connectors/${w.body.id}/deliveries`, { token: owner.token });
    expect(deliveries.body[0]).toMatchObject({ status: 'ok', statusCode: 200, attempt: 1, event: 'comment.created' });

    // Updating with the masked secret keeps the stored one.
    const upd = await call(t.app, 'PATCH', `/connectors/${w.body.id}`, { token: owner.token, body: { name: 'Renamed', config: { webhookUrl: 'https://hooks.example.com/in', secret: '••••••••' } } });
    expect(upd.body.name).toBe('Renamed');
    t.hooks.requests = [];
    const test = await call(t.app, 'POST', `/connectors/${w.body.id}/test`, { token: owner.token });
    expect(test.body.status).toBe('ok');
    const tr = t.hooks.requests[0]!;
    expect(tr.headers!['x-prototyle-signature']).toBe(webhookSignature(tr.headers!['x-prototyle-timestamp']!, tr.body!, 'wh-secret'));

    for (const c of [f, d, w, other]) expect((await call(t.app, 'DELETE', `/connectors/${c.body.id}`, { token: owner.token })).status).toBe(204);
  });

  it('retries failed deliveries up to 3 attempts and logs each one', async () => {
    const w = await create({ type: 'webhook', name: 'Flaky', config: { webhookUrl: 'https://hooks.example.com/flaky' }, events: ['comment.created'] });
    let n = 0;
    t.hooks.respond = () => (++n < 3 ? { status: 503, body: 'busy' } : { status: 200, body: 'ok' });
    await call(t.app, 'POST', `/projects/${projectId}/comments`, { token: owner.token, body: { pageId, body: 'retry me' } });
    await t.app.services.notifications.flush();
    const log = (await call(t.app, 'GET', `/connectors/${w.body.id}/deliveries`, { token: owner.token })).body;
    expect(log.map((x: any) => [x.attempt, x.status]).sort()).toEqual([
      [1, 'failed'],
      [2, 'failed'],
      [3, 'ok'],
    ]);
    const c = (await call(t.app, 'GET', `/workspaces/${ws}/connectors`, { token: owner.token })).body.find((x: any) => x.id === w.body.id);
    expect(c.lastDeliveryStatus).toBe('ok');

    // Permanent client errors are not retried.
    t.hooks.requests = [];
    t.hooks.respond = () => ({ status: 404, body: 'gone' });
    await call(t.app, 'POST', `/projects/${projectId}/comments`, { token: owner.token, body: { pageId, body: 'gone' } });
    await t.app.services.notifications.flush();
    expect(t.hooks.requests).toHaveLength(1);
    await call(t.app, 'DELETE', `/connectors/${w.body.id}`, { token: owner.token });
  });

  it('sends email connectors through the mailer', async () => {
    const e = await create({ type: 'email', name: 'Team inbox', config: { recipients: ['Team@Example.com', 'not-an-email'] }, events: ['comment.created'] });
    expect(e.body.config.recipients).toEqual(['team@example.com']);
    t.mailer.sent = [];
    await call(t.app, 'POST', `/projects/${projectId}/comments`, { token: owner.token, body: { pageId, body: 'mail me' } });
    await t.app.services.notifications.flush();
    expect(t.mailer.to('team@example.com')).toHaveLength(1);
  });
});
