import type { FastifyInstance } from 'fastify';
import { PLANS } from '@prototyle/api';
import { z } from 'zod';
import { IdParams, meta, parse, userId, email, type RouteDeps } from './helpers';

export async function billingRoutes(app: FastifyInstance, { svc }: RouteDeps) {
  app.get('/billing/plans', async () => Object.values(PLANS));

  app.get('/workspaces/:id/billing', async (req) => svc.billing.overview(parse(IdParams, req.params).id, userId(req)));

  app.post('/workspaces/:id/billing/checkout', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const body = parse(
      z.object({
        plan: z.enum(['pro', 'team']),
        interval: z.enum(['month', 'year']),
        currency: z.enum(['usd', 'cny']),
        seats: z.number().int().min(1).max(10_000).optional(),
        provider: z.enum(['stripe', 'wechatpay', 'alipay']),
        returnUrl: z.string().max(2000).optional(),
        mode: z.enum(['page', 'qrcode', 'native', 'h5']).optional(),
      }),
      req.body,
    );
    return svc.billing.checkout(parse(IdParams, req.params).id, userId(req), body, meta(req));
  });

  app.get('/billing/orders/:id', async (req) => svc.billing.orderStatus(parse(IdParams, req.params).id, userId(req)));

  app.post('/workspaces/:id/billing/portal', async (req) => {
    const body = parse(z.object({ returnUrl: z.string().max(2000) }), req.body);
    return svc.billing.portal(parse(IdParams, req.params).id, userId(req), body.returnUrl);
  });

  app.post('/workspaces/:id/billing/cancel', async (req) => {
    const body = parse(z.object({ atPeriodEnd: z.boolean().optional() }), req.body);
    return svc.billing.cancel(parse(IdParams, req.params).id, userId(req), body.atPeriodEnd ?? true, meta(req));
  });

  app.post('/workspaces/:id/billing/resume', async (req) => svc.billing.resume(parse(IdParams, req.params).id, userId(req), meta(req)));

  app.post('/workspaces/:id/billing/seats', async (req) => {
    const body = parse(z.object({ seats: z.number().int().min(1).max(10_000) }), req.body);
    return svc.billing.changeSeats(parse(IdParams, req.params).id, userId(req), body.seats, meta(req));
  });

  app.post('/workspaces/:id/billing/plan', async (req) => {
    const body = parse(z.object({ plan: z.enum(['free', 'pro', 'team', 'enterprise']) }), req.body);
    return svc.billing.changePlan(parse(IdParams, req.params).id, userId(req), body.plan, meta(req));
  });

  app.get('/invoices/:id/html', async (req, reply) => {
    const q = parse(z.object({ sig: z.string().max(100).optional() }), req.query);
    const html = await svc.billing.invoiceHtml(parse(IdParams, req.params).id, q.sig, req.auth?.userId ?? null);
    return reply.type('text/html; charset=utf-8').header('cache-control', 'private, no-store').header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'").send(html);
  });

  app.post('/enterprise/leads', { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } } }, async (req) => {
    const body = parse(
      z.object({
        name: z.string().trim().min(1).max(100),
        email,
        company: z.string().trim().min(1).max(200),
        seats: z.number().int().min(1).max(1_000_000),
        phone: z.string().max(40).optional(),
        message: z.string().max(5000).optional(),
        needs: z.array(z.enum(['sso', 'auditLog', 'selfHost', 'invoice', 'training', 'other'])).max(6).optional(),
      }),
      req.body,
    );
    await svc.billing.createLead(body, req.auth?.userId ?? null, meta(req));
    return { ok: true as const };
  });
}

/** Payment provider callbacks: registered in a scope that keeps the raw request body. */
export async function billingWebhookRoutes(app: FastifyInstance, { svc }: RouteDeps) {
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: 1024 * 1024 }, (_req, body, done) => done(null, body));

  app.post('/billing/webhooks/stripe', async (req) => {
    const sig = req.headers['stripe-signature'];
    const type = await svc.billing.handleStripeWebhook(req.body as Buffer, typeof sig === 'string' ? sig : undefined);
    return { received: true, type };
  });

  app.post('/billing/webhooks/wechatpay', async (req, reply) => {
    try {
      await svc.billing.handleWechatNotification(req.headers as Record<string, string>, (req.body as Buffer).toString('utf8'));
      return reply.status(200).send({ code: 'SUCCESS', message: 'OK' });
    } catch (err) {
      req.log.warn({ err }, 'WeChat Pay notification rejected');
      // A non-2xx answer makes WeChat Pay retry later.
      return reply.status(400).send({ code: 'FAIL', message: (err as Error).message.slice(0, 100) });
    }
  });

  app.post('/billing/webhooks/alipay', async (req, reply) => {
    // Decode the form ourselves so signature verification sees exactly what Alipay sent.
    const params = Object.fromEntries(new URLSearchParams((req.body as Buffer).toString('utf8')));
    let ok = false;
    try {
      ok = await svc.billing.handleAlipayNotification(params);
    } catch (err) {
      req.log.warn({ err }, 'Alipay notification failed');
    }
    return reply.type('text/plain').send(ok ? 'success' : 'failure');
  });
}
