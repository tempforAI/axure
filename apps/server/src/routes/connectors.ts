import type { FastifyInstance } from 'fastify';
import { CONNECTOR_TYPES, NOTIFICATION_EVENTS, type ConnectorType, type NotificationEvent } from '@prototyle/api';
import { z } from 'zod';
import { verifyAccessToken } from '../lib/jwt';
import { HttpError, notConfigured } from '../lib/errors';
import { BINDING_COOKIE } from '../services/redirects';
import { IdParams, meta, parse, userId, type RouteDeps } from './helpers';

const Body = z.object({
  type: z.enum(CONNECTOR_TYPES as [ConnectorType, ...ConnectorType[]]),
  name: z.string().max(100),
  config: z.object({
    webhookUrl: z.string().max(2000).optional(),
    secret: z.string().max(500).optional(),
    recipients: z.array(z.string().max(254)).max(50).optional(),
    slackTeam: z.string().max(200).optional(),
    slackChannel: z.string().max(200).optional(),
    headers: z.record(z.string(), z.string().max(1000)).optional(),
  }),
  events: z.array(z.enum(NOTIFICATION_EVENTS as [NotificationEvent, ...NotificationEvent[]])).max(20),
  projectIds: z.array(z.string().max(64)).max(500).optional(),
  enabled: z.boolean().optional(),
});

export async function connectorRoutes(app: FastifyInstance, { svc }: RouteDeps) {
  const { config } = svc.ctx;

  app.get('/workspaces/:id/connectors', async (req) => svc.connectors.list(parse(IdParams, req.params).id, userId(req)));

  app.post('/workspaces/:id/connectors', async (req) => svc.connectors.create(parse(IdParams, req.params).id, userId(req), parse(Body, req.body), meta(req)));

  app.patch('/connectors/:id', async (req) => svc.connectors.update(parse(IdParams, req.params).id, userId(req), parse(Body.partial(), req.body), meta(req)));

  app.delete('/connectors/:id', async (req, reply) => {
    await svc.connectors.remove(parse(IdParams, req.params).id, userId(req), meta(req));
    return reply.status(204).send();
  });

  app.post('/connectors/:id/test', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => svc.connectors.test(parse(IdParams, req.params).id, userId(req)));

  app.get('/connectors/:id/deliveries', async (req) => svc.connectors.deliveries(parse(IdParams, req.params).id, userId(req)));

  // ---------------------------------------------------------------- Add to Slack

  app.get('/connectors/slack/oauth/start', async (req, reply) => {
    if (!config.slack) throw notConfigured('Slack');
    const q = parse(z.object({ workspaceId: z.string().max(64), redirect: z.string().max(2000), token: z.string().max(4000) }), req.query);
    const claims = await verifyAccessToken(config, q.token);
    if (!claims) throw new HttpError(401, 'unauthorized', 'Sign in again to connect Slack.');
    if (!svc.redirects.isAllowedRedirect(q.redirect)) throw new HttpError(400, 'invalid_redirect', 'This redirect address is not allowed.');
    await svc.workspaces.requireRole(q.workspaceId, claims.userId, 'admin');
    await svc.entitlements.require(q.workspaceId, 'connectors', 'connectors');
    const { state, binding } = await svc.redirects.create('slack', 'slack', { workspaceId: q.workspaceId, userId: claims.userId, redirect: q.redirect }, req.cookies[BINDING_COOKIE]);
    reply.setCookie(BINDING_COOKIE, binding, { path: '/api/v1/', httpOnly: true, secure: config.publicApiUrl.startsWith('https://'), sameSite: 'lax', maxAge: 900 });
    return reply.redirect(svc.connectors.slackAuthorizeUrl(state), 302);
  });

  app.get('/connectors/slack/oauth/callback', async (req, reply) => {
    const q = req.query as Record<string, string>;
    const stored = await svc.redirects.consume<{ workspaceId: string; userId: string; redirect: string }>('slack', q.state, req.cookies[BINDING_COOKIE]);
    if (!stored) return reply.redirect(svc.redirects.withParams(`${config.publicAppUrl}/`, { error: 'invalid_state' }), 302);
    const { workspaceId, userId: uid, redirect } = stored.data;
    if (q.error || !q.code) return reply.redirect(svc.redirects.withParams(redirect, { error: q.error ?? 'access_denied' }), 302);
    try {
      await svc.workspaces.requireRole(workspaceId, uid, 'admin');
      const connector = await svc.connectors.slackInstall(q.code, workspaceId, uid);
      return reply.redirect(svc.redirects.withParams(redirect, { connector: connector.id }), 302);
    } catch (err) {
      const e = err instanceof HttpError ? err : new HttpError(500, 'slack_install_failed', 'Slack installation failed.');
      if (!(err instanceof HttpError)) req.log.error({ err }, 'Slack install failed');
      return reply.redirect(svc.redirects.withParams(redirect, { error: e.code, error_description: e.message }), 302);
    }
  });
}
