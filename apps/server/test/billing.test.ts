import { createCipheriv, createPublicKey, createSign, createVerify, randomBytes } from 'node:crypto';
import Stripe from 'stripe';
import { beforeAll, describe, expect, it } from 'vitest';
import { rsa2Sign, rsa2Verify, signContent } from '../src/lib/alipay';
import { decryptResource, verifySignature } from '../src/lib/wechatpay';
import { call, createTestApp, json, registerUser, teamWorkspace, type TestApp, type TestUser } from './helpers';
import { bare, rsaPair } from './keys';

const merchant = rsaPair(); // our WeChat Pay merchant key
const platform = rsaPair(); // WeChat Pay platform key
const API_V3_KEY = 'abcdefghijklmnopqrstuvwxyz012345'; // 32 bytes
const aliApp = rsaPair();
const aliPlatform = rsaPair();
const WHSEC = 'whsec_test_secret';
const stripe = new Stripe('sk_test_dummy');

let t: TestApp;
let owner: TestUser;
let ws: string;

beforeAll(async () => {
  t = await createTestApp({
    STRIPE_SECRET_KEY: 'sk_test_dummy',
    STRIPE_WEBHOOK_SECRET: WHSEC,
    WECHATPAY_MCH_ID: '1900000001',
    WECHATPAY_APP_ID: 'wxapp123',
    WECHATPAY_API_V3_KEY: API_V3_KEY,
    WECHATPAY_MCH_SERIAL_NO: 'MCHSERIAL',
    WECHATPAY_MCH_PRIVATE_KEY: merchant.privateKey.replace(/\n/g, '\\n'),
    WECHATPAY_PLATFORM_CERT: platform.publicKey,
    ALIPAY_APP_ID: '2021000000000002',
    ALIPAY_PRIVATE_KEY: bare(aliApp.privateKey),
    ALIPAY_PUBLIC_KEY: bare(aliPlatform.publicKey),
    MAIL_SALES: 'sales@prototyle.test',
  });
  owner = await registerUser(t.app, { name: 'Payer' });
  // Notification emails only go to verified addresses.
  await t.db.exec('UPDATE users SET email_verified = true WHERE id = $1', [owner.user.id]);
  ws = await teamWorkspace(t, owner, 'free');
});

// --------------------------------------------------------------- helpers mimicking the providers

function wxSign(ts: string, nonce: string, body: string) {
  return createSign('RSA-SHA256').update(`${ts}\n${nonce}\n${body}\n`).sign(platform.privateKey, 'base64');
}
function wxSignedResponse(data: unknown, status = 200) {
  const body = JSON.stringify(data);
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = randomBytes(8).toString('hex');
  return new Response(body, { status, headers: { 'content-type': 'application/json', 'wechatpay-timestamp': ts, 'wechatpay-nonce': nonce, 'wechatpay-signature': wxSign(ts, nonce, body), 'wechatpay-serial': 'PLATFORM' } });
}
function wxEncrypt(plaintext: string, associated = 'transaction') {
  const nonce = randomBytes(6).toString('hex'); // 12 chars
  const c = createCipheriv('aes-256-gcm', Buffer.from(API_V3_KEY), Buffer.from(nonce));
  c.setAAD(Buffer.from(associated));
  const ct = Buffer.concat([c.update(plaintext, 'utf8'), c.final(), c.getAuthTag()]);
  return { algorithm: 'AEAD_AES_256_GCM', ciphertext: ct.toString('base64'), associated_data: associated, nonce, original_type: 'transaction' };
}
function wxNotification(tx: Record<string, unknown>, opts: { badSig?: boolean; ts?: number } = {}) {
  const body = JSON.stringify({ id: 'EV-1', create_time: new Date().toISOString(), event_type: 'TRANSACTION.SUCCESS', resource_type: 'encrypt-resource', resource: wxEncrypt(JSON.stringify(tx)), summary: '支付成功' });
  const ts = String(opts.ts ?? Math.floor(Date.now() / 1000));
  const nonce = randomBytes(8).toString('hex');
  const sig = wxSign(ts, nonce, opts.badSig ? `${body} ` : body);
  return { body, headers: { 'content-type': 'application/json', 'wechatpay-timestamp': ts, 'wechatpay-nonce': nonce, 'wechatpay-signature': sig, 'wechatpay-serial': 'PLATFORM' } };
}
function aliNotify(params: Record<string, string>) {
  const p = { notify_time: '2026-01-01 12:00:00', notify_type: 'trade_status_sync', notify_id: 'n1', app_id: '2021000000000002', charset: 'utf-8', version: '1.0', sign_type: 'RSA2', ...params };
  return { ...p, sign: rsa2Sign(signContent(p, ['sign', 'sign_type']), aliPlatform.privateKey) };
}

// --------------------------------------------------------------- unit level

describe('WeChat Pay crypto', () => {
  it('decrypts AEAD_AES_256_GCM resources and rejects tampering', () => {
    const res = wxEncrypt('{"hello":"世界"}');
    expect(decryptResource(res, API_V3_KEY)).toBe('{"hello":"世界"}');
    const bad = { ...res, associated_data: 'other' };
    expect(() => decryptResource(bad, API_V3_KEY)).toThrow();
  });

  it('verifies platform signatures', () => {
    const key = createPublicKey(platform.publicKey);
    const sig = wxSign('1', 'n', 'body');
    expect(verifySignature('1', 'n', 'body', sig, key)).toBe(true);
    expect(verifySignature('1', 'n', 'body2', sig, key)).toBe(false);
  });
});

describe('Alipay RSA2', () => {
  it('signs sorted non-empty params and verifies', () => {
    const content = signContent({ b: '2', a: '1', empty: '', sign: 'x', c: '中文' });
    expect(content).toBe('a=1&b=2&c=中文');
    const sig = rsa2Sign(content, bare(aliApp.privateKey));
    expect(rsa2Verify(content, sig, aliApp.publicKey)).toBe(true);
    expect(rsa2Verify(`${content}&d=4`, sig, aliApp.publicKey)).toBe(false);
  });
});

// --------------------------------------------------------------- API level

describe('billing overview and plans', () => {
  it('lists plans and providers', async () => {
    const plans = await call(t.app, 'GET', '/billing/plans');
    expect(plans.body.map((p: any) => p.id)).toEqual(['free', 'pro', 'team', 'enterprise']);
    const o = await call(t.app, 'GET', `/workspaces/${ws}/billing`, { token: owner.token });
    expect(o.status).toBe(200);
    expect(o.body.subscription.plan).toBe('free');
    expect(o.body.providers.sort()).toEqual(['alipay', 'stripe', 'wechatpay']);
  });

  it('requires an admin', async () => {
    const other = await registerUser(t.app);
    expect((await call(t.app, 'GET', `/workspaces/${ws}/billing`, { token: other.token })).status).toBe(404);
  });
});

describe('WeChat Pay checkout', () => {
  it('creates a signed native order, then activates the plan from a verified callback', async () => {
    let orderBody: any;
    t.fetch.on('POST', 'https://api.mch.weixin.qq.com/v3/pay/transactions/native', ({ headers, body }) => {
      // Our request is signed with the merchant key.
      const auth = headers.get('authorization')!;
      expect(auth).toMatch(/^WECHATPAY2-SHA256-RSA2048 /);
      const f = Object.fromEntries([...auth.matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
      expect(f.mchid).toBe('1900000001');
      expect(f.serial_no).toBe('MCHSERIAL');
      const msg = `POST\n/v3/pay/transactions/native\n${f.timestamp}\n${f.nonce_str}\n${body}\n`;
      expect(createVerify('RSA-SHA256').update(msg).verify(merchant.publicKey, f.signature!, 'base64')).toBe(true);
      orderBody = JSON.parse(body);
      return wxSignedResponse({ code_url: 'weixin://wxpay/bizpayurl?pr=abc' });
    });
    const r = await call(t.app, 'POST', `/workspaces/${ws}/billing/checkout`, { token: owner.token, body: { plan: 'team', interval: 'month', currency: 'cny', seats: 3, provider: 'wechatpay', mode: 'native' } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ kind: 'qrcode', codeUrl: 'weixin://wxpay/bizpayurl?pr=abc', amount: 6900 * 3, currency: 'cny' });
    expect(orderBody).toMatchObject({ appid: 'wxapp123', mchid: '1900000001', out_trade_no: r.body.orderId, amount: { total: 20700, currency: 'CNY' }, notify_url: 'http://api.test/api/v1/billing/webhooks/wechatpay' });

    const tx = { appid: 'wxapp123', mchid: '1900000001', out_trade_no: r.body.orderId, transaction_id: '4200000001', trade_state: 'SUCCESS', amount: { total: 20700, currency: 'CNY' } };

    // Forged signature and wrong amount are refused (non-2xx makes WeChat retry).
    const forged = wxNotification(tx, { badSig: true });
    expect((await t.app.inject({ method: 'POST', url: '/api/v1/billing/webhooks/wechatpay', headers: forged.headers, payload: forged.body })).statusCode).toBe(400);
    const stale = wxNotification(tx, { ts: Math.floor(Date.now() / 1000) - 3600 });
    expect((await t.app.inject({ method: 'POST', url: '/api/v1/billing/webhooks/wechatpay', headers: stale.headers, payload: stale.body })).statusCode).toBe(400);
    const cheap = wxNotification({ ...tx, amount: { total: 1, currency: 'CNY' } });
    expect((await t.app.inject({ method: 'POST', url: '/api/v1/billing/webhooks/wechatpay', headers: cheap.headers, payload: cheap.body })).statusCode).toBe(400);

    const good = wxNotification(tx);
    const res = await t.app.inject({ method: 'POST', url: '/api/v1/billing/webhooks/wechatpay', headers: good.headers, payload: good.body });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ code: 'SUCCESS', message: 'OK' });
    // Duplicate deliveries are idempotent.
    const again = wxNotification(tx);
    expect((await t.app.inject({ method: 'POST', url: '/api/v1/billing/webhooks/wechatpay', headers: again.headers, payload: again.body })).statusCode).toBe(200);
    await t.app.services.notifications.flush();

    const status = await call(t.app, 'GET', `/billing/orders/${r.body.orderId}`, { token: owner.token });
    expect(status.body).toMatchObject({ status: 'paid', plan: 'team', amount: 20700 });
    const o = await call(t.app, 'GET', `/workspaces/${ws}/billing`, { token: owner.token });
    expect(o.body.subscription).toMatchObject({ plan: 'team', seats: 3, status: 'active', provider: 'wechatpay', autoRenew: false });
    expect(o.body.invoices).toHaveLength(1);
    const inv = o.body.invoices[0];
    expect(inv.number).toMatch(/^PT-\d{4}-\d{6}$/);
    expect(inv.amount).toBe(20700);

    // Printable invoice with its signed link; a wrong signature without a session is refused.
    const html = await t.app.inject({ method: 'GET', url: new URL(inv.url).pathname + new URL(inv.url).search });
    expect(html.statusCode).toBe(200);
    expect(html.body).toContain(inv.number);
    const forgedLink = await t.app.inject({ method: 'GET', url: `/api/v1/invoices/${inv.id}/html?sig=nope` });
    expect(forgedLink.statusCode).toBeGreaterThanOrEqual(401);

    // Billing emails went to the admin.
    expect(t.mailer.to(owner.user.email).some((m) => /paid|支付|Payment/i.test(m.subject))).toBe(true);
  });
});

describe('Alipay checkout', () => {
  it('creates a precreate QR order and activates the plan from a verified notification', async () => {
    const u = await registerUser(t.app);
    t.fetch.on('POST', 'https://openapi.alipay.com/gateway.do', ({ body }) => {
      const p = Object.fromEntries(new URLSearchParams(body));
      expect(p.method).toBe('alipay.trade.precreate');
      expect(rsa2Verify(signContent(p), p.sign!, aliApp.publicKey)).toBe(true);
      const biz = JSON.parse(p.biz_content!);
      expect(biz.total_amount).toBe('39.00');
      const payload = JSON.stringify({ code: '10000', msg: 'Success', out_trade_no: biz.out_trade_no, qr_code: 'https://qr.alipay.com/abc' });
      return new Response(`{"alipay_trade_precreate_response":${payload},"sign":"${rsa2Sign(payload, aliPlatform.privateKey)}"}`);
    });
    const r = await call(t.app, 'POST', `/workspaces/${u.workspaceId}/billing/checkout`, { token: u.token, body: { plan: 'pro', interval: 'month', currency: 'cny', provider: 'alipay', mode: 'qrcode' } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ kind: 'qrcode', codeUrl: 'https://qr.alipay.com/abc', amount: 3900 });

    const post = (params: Record<string, string>) =>
      t.app.inject({ method: 'POST', url: '/api/v1/billing/webhooks/alipay', headers: { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' }, payload: new URLSearchParams(params).toString() });

    const tampered = aliNotify({ out_trade_no: r.body.orderId, trade_no: 'T1', trade_status: 'TRADE_SUCCESS', total_amount: '39.00' });
    expect((await post({ ...tampered, total_amount: '0.01' })).body).toBe('failure');
    const wrongAmount = aliNotify({ out_trade_no: r.body.orderId, trade_no: 'T1', trade_status: 'TRADE_SUCCESS', total_amount: '0.01' });
    expect((await post(wrongAmount)).body).toBe('failure');
    const ok = aliNotify({ out_trade_no: r.body.orderId, trade_no: 'T1', trade_status: 'TRADE_SUCCESS', total_amount: '39.00', subject: 'Prototyle Pro' });
    expect((await post(ok)).body).toBe('success');

    const o = await call(t.app, 'GET', `/workspaces/${u.workspaceId}/billing`, { token: u.token });
    expect(o.body.subscription).toMatchObject({ plan: 'pro', status: 'active', provider: 'alipay' });
  });

  it('builds a signed page.pay redirect', async () => {
    const u = await registerUser(t.app);
    const r = await call(t.app, 'POST', `/workspaces/${u.workspaceId}/billing/checkout`, { token: u.token, body: { plan: 'pro', interval: 'year', currency: 'cny', provider: 'alipay', mode: 'page' } });
    expect(r.body.kind).toBe('redirect');
    const url = new URL(r.body.url);
    expect(url.origin + url.pathname).toBe('https://openapi.alipay.com/gateway.do');
    const p = Object.fromEntries(url.searchParams);
    expect(p.method).toBe('alipay.trade.page.pay');
    expect(rsa2Verify(signContent(p), p.sign!, aliApp.publicKey)).toBe(true);
    expect(JSON.parse(p.biz_content!).total_amount).toBe('390.00');
  });

  it('refuses non-CNY prepaid checkouts', async () => {
    const r = await call(t.app, 'POST', `/workspaces/${ws}/billing/checkout`, { token: owner.token, body: { plan: 'team', interval: 'month', currency: 'usd', seats: 3, provider: 'alipay' } });
    expect(r.status).toBe(400);
  });
});

describe('Stripe', () => {
  it('creates a Checkout session through the (mocked) Stripe API', async () => {
    const u = await registerUser(t.app);
    t.fetch.on('POST', 'https://api.stripe.com/v1/checkout/sessions', ({ body, headers }) => {
      expect(headers.get('authorization')).toBe('Bearer sk_test_dummy');
      const p = new URLSearchParams(body);
      expect(p.get('mode')).toBe('subscription');
      expect(p.get('line_items[0][price_data][unit_amount]')).toBe('600');
      expect(p.get('metadata[workspaceId]')).toBe(u.workspaceId);
      return json({ id: 'cs_test_1', object: 'checkout.session', url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
    });
    const r = await call(t.app, 'POST', `/workspaces/${u.workspaceId}/billing/checkout`, { token: u.token, body: { plan: 'pro', interval: 'month', currency: 'usd', provider: 'stripe' } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ kind: 'redirect', url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
  });

  it('verifies webhook signatures and syncs subscriptions and invoices', async () => {
    const u = await registerUser(t.app);
    const team = await teamWorkspace(t, u, 'free');
    const now = Math.floor(Date.now() / 1000);
    const subscription = {
      id: 'sub_123',
      object: 'subscription',
      customer: 'cus_123',
      status: 'active',
      currency: 'usd',
      cancel_at_period_end: false,
      current_period_start: now,
      current_period_end: now + 30 * 86400,
      metadata: { workspaceId: team, plan: 'team' },
      items: { object: 'list', data: [{ id: 'si_1', quantity: 5, price: { id: 'price_1', unit_amount: 1000, recurring: { interval: 'month' }, metadata: {} } }] },
    };
    const send = (event: unknown, secret = WHSEC) => {
      const payload = JSON.stringify(event);
      const header = stripe.webhooks.generateTestHeaderString({ payload, secret });
      return t.app.inject({ method: 'POST', url: '/api/v1/billing/webhooks/stripe', headers: { 'content-type': 'application/json', 'stripe-signature': header }, payload });
    };
    const event = { id: 'evt_1', object: 'event', type: 'customer.subscription.updated', data: { object: subscription } };

    const bad = await send(event, 'whsec_wrong');
    expect(bad.statusCode).toBe(400);
    expect(JSON.parse(bad.body).error.code).toBe('invalid_signature');
    const unsigned = await t.app.inject({ method: 'POST', url: '/api/v1/billing/webhooks/stripe', headers: { 'content-type': 'application/json' }, payload: JSON.stringify(event) });
    expect(unsigned.statusCode).toBe(400);

    const ok = await send(event);
    expect(ok.statusCode).toBe(200);
    expect(JSON.parse(ok.body)).toEqual({ received: true, type: 'customer.subscription.updated' });
    let o = await call(t.app, 'GET', `/workspaces/${team}/billing`, { token: u.token });
    expect(o.body.subscription).toMatchObject({ plan: 'team', seats: 5, status: 'active', provider: 'stripe', autoRenew: true, interval: 'month', currency: 'usd' });

    const invoice = {
      id: 'in_1',
      object: 'invoice',
      customer: 'cus_123',
      subscription: 'sub_123',
      amount_paid: 5000,
      currency: 'usd',
      status: 'paid',
      number: 'STRIPE-0001',
      hosted_invoice_url: 'https://invoice.stripe.com/i/1',
      period_start: now,
      period_end: now + 30 * 86400,
      lines: { object: 'list', data: [] },
    };
    expect((await send({ id: 'evt_2', object: 'event', type: 'invoice.paid', data: { object: invoice } })).statusCode).toBe(200);
    expect((await send({ id: 'evt_2', object: 'event', type: 'invoice.paid', data: { object: invoice } })).statusCode).toBe(200);
    o = await call(t.app, 'GET', `/workspaces/${team}/billing`, { token: u.token });
    expect(o.body.invoices).toHaveLength(1);
    expect(o.body.invoices[0]).toMatchObject({ amount: 5000, currency: 'usd', provider: 'stripe', status: 'paid' });

    expect((await send({ id: 'evt_3', object: 'event', type: 'invoice.payment_failed', data: { object: { ...invoice, id: 'in_2', status: 'open' } } })).statusCode).toBe(200);
    o = await call(t.app, 'GET', `/workspaces/${team}/billing`, { token: u.token });
    expect(o.body.subscription.status).toBe('past_due');

    expect((await send({ id: 'evt_4', object: 'event', type: 'customer.subscription.deleted', data: { object: { ...subscription, status: 'canceled' } } })).statusCode).toBe(200);
    o = await call(t.app, 'GET', `/workspaces/${team}/billing`, { token: u.token });
    expect(o.body.subscription.plan).toBe('free');
  });
});

describe('plan expiry and enterprise', () => {
  it('reminds 7 and 1 days before a prepaid plan ends and then expires it', async () => {
    const u = await registerUser(t.app, { name: 'Expiring' });
    await t.db.exec('UPDATE users SET email_verified = true WHERE id = $1', [u.user.id]);
    const end = new Date(Date.now() + 5 * 86_400_000);
    await t.app.services.billing.forceSubscription(u.workspaceId, { plan: 'pro', status: 'active', provider: 'wechatpay', interval: 'month', currency: 'cny', periodStart: new Date(Date.now() - 25 * 86_400_000), periodEnd: end });
    t.mailer.sent = [];
    const r1 = await t.app.services.billing.runExpiryJob();
    expect(r1.reminded).toBeGreaterThanOrEqual(1);
    await t.app.services.notifications.flush();
    expect(t.mailer.to(u.user.email).some((m) => /ends in 5 days/.test(m.subject))).toBe(true);
    // No duplicate reminder for the same threshold.
    const before = t.mailer.to(u.user.email).length;
    await t.app.services.billing.runExpiryJob();
    await t.app.services.notifications.flush();
    expect(t.mailer.to(u.user.email).length).toBe(before);

    t.now.value = new Date(end.getTime() - 12 * 3_600_000);
    try {
      await t.app.services.billing.runExpiryJob();
      await t.app.services.notifications.flush();
      expect(t.mailer.to(u.user.email).some((m) => /ends in 1 day /.test(m.subject))).toBe(true);
      t.now.value = new Date(end.getTime() + 60_000);
      const r3 = await t.app.services.billing.runExpiryJob();
      expect(r3.expired).toBeGreaterThanOrEqual(1);
      const o = await call(t.app, 'GET', `/workspaces/${u.workspaceId}/billing`, { token: u.token });
      expect(o.body.subscription.status).toBe('expired');
    } finally {
      t.now.value = null;
    }
  });

  it('stores enterprise leads and mails sales', async () => {
    const r = await call(t.app, 'POST', '/enterprise/leads', { body: { name: 'Li Lei', email: 'lilei@corp.example', company: 'Corp', seats: 300, needs: ['sso', 'selfHost'] } });
    expect(r.status).toBe(200);
    const mail = t.mailer.to('sales@prototyle.test').at(-1)!;
    expect(mail.subject).toContain('Corp');
    expect(mail.replyTo).toBe('lilei@corp.example');
  });

  it('gates SSO and audit logs on the Enterprise plan', async () => {
    const u = await registerUser(t.app);
    const team = await teamWorkspace(t, u, 'team');
    const sso = await call(t.app, 'PUT', `/workspaces/${team}/sso`, { token: u.token, body: { enabled: true, type: 'oidc', domains: ['corp.example'], enforce: false, defaultRole: 'viewer', oidc: { issuer: 'https://idp.corp.example', clientId: 'x', clientSecret: 'y' } } });
    expect(sso.status).toBe(402);
    expect((await call(t.app, 'GET', `/workspaces/${team}/audit-logs`, { token: u.token })).status).toBe(402);
    await t.app.services.billing.forceSubscription(team, { plan: 'enterprise' });
    const logs = await call(t.app, 'GET', `/workspaces/${team}/audit-logs`, { token: u.token });
    expect(logs.status).toBe(200);
    expect(logs.body.items.length).toBeGreaterThan(0);
    const csv = await t.app.inject({ method: 'GET', url: `/api/v1/workspaces/${team}/audit-logs/export?token=${encodeURIComponent(u.token)}` });
    expect(csv.statusCode).toBe(200);
    expect(String(csv.headers['content-type'])).toContain('text/csv');
    expect(csv.body.split('\n')[0]).toContain('action');
  });
});
