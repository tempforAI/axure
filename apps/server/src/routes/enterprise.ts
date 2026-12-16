import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { SsoConfigSchema } from '../services/sso';
import { IdParams, meta, parse, userId, type RouteDeps } from './helpers';

export async function enterpriseRoutes(app: FastifyInstance, { svc }: RouteDeps) {
  app.get('/workspaces/:id/sso', async (req) => svc.sso.get(parse(IdParams, req.params).id, userId(req)));

  app.put('/workspaces/:id/sso', async (req) => svc.sso.update(parse(IdParams, req.params).id, userId(req), parse(SsoConfigSchema, req.body), meta(req)));

  app.get('/workspaces/:id/audit-logs', async (req) => {
    const { id } = parse(IdParams, req.params);
    const q = parse(z.object({ cursor: z.string().max(40).optional(), action: z.string().max(100).optional(), actorId: z.string().max(64).optional(), limit: z.coerce.number().int().min(1).max(200).optional() }), req.query);
    await svc.workspaces.requireRole(id, userId(req), 'admin');
    await svc.entitlements.require(id, 'auditLog', 'audit logs');
    return svc.audit.list(id, q);
  });

  app.get('/workspaces/:id/audit-logs/export', { config: { queryToken: true } }, async (req, reply) => {
    const { id } = parse(IdParams, req.params);
    await svc.workspaces.requireRole(id, userId(req), 'admin');
    await svc.entitlements.require(id, 'auditLog', 'audit logs');
    await svc.audit.log({ workspaceId: id, actorId: userId(req), action: 'audit.export', targetType: 'workspace', targetId: id, meta: meta(req) });
    const csv = await svc.audit.exportCsv(id);
    return reply
      .type('text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="prototyle-audit-${id}-${new Date().toISOString().slice(0, 10)}.csv"`)
      .header('cache-control', 'no-store')
      .send(csv);
  });
}
