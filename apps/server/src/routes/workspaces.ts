import type { FastifyInstance } from 'fastify';
import { ROLES, type Role } from '@prototyle/api';
import { z } from 'zod';
import { IdParams, meta, parse, userId, type RouteDeps } from './helpers';

const RoleSchema = z.enum(ROLES as [Role, ...Role[]]);

export async function workspaceRoutes(app: FastifyInstance, { svc }: RouteDeps) {
  app.get('/workspaces', async (req) => svc.workspaces.list(userId(req)));

  app.post('/workspaces', async (req) => {
    const body = parse(z.object({ name: z.string().trim().min(1).max(100) }), req.body);
    return svc.workspaces.create(userId(req), body.name, meta(req));
  });

  app.get('/workspaces/:id', async (req) => svc.workspaces.get(parse(IdParams, req.params).id, userId(req)));

  app.patch('/workspaces/:id', async (req) => {
    const body = parse(
      z.object({ name: z.string().trim().min(1).max(100).optional(), slug: z.string().trim().toLowerCase().max(48).optional(), avatarUrl: z.string().max(500_000).nullable().optional() }),
      req.body,
    );
    return svc.workspaces.update(parse(IdParams, req.params).id, userId(req), body, meta(req));
  });

  app.delete('/workspaces/:id', async (req, reply) => {
    await svc.workspaces.remove(parse(IdParams, req.params).id, userId(req), meta(req));
    return reply.status(204).send();
  });

  app.get('/workspaces/:id/members', async (req) => svc.workspaces.members(parse(IdParams, req.params).id, userId(req)));

  app.patch('/workspaces/:id/members/:userId', async (req) => {
    const p = parse(z.object({ id: z.string().max(64), userId: z.string().max(64) }), req.params);
    const body = parse(z.object({ role: RoleSchema }), req.body);
    return svc.workspaces.updateMember(p.id, userId(req), p.userId, body.role, meta(req));
  });

  app.delete('/workspaces/:id/members/:userId', async (req, reply) => {
    const p = parse(z.object({ id: z.string().max(64), userId: z.string().max(64) }), req.params);
    await svc.workspaces.removeMember(p.id, userId(req), p.userId, meta(req));
    return reply.status(204).send();
  });

  app.get('/workspaces/:id/invitations', async (req) => svc.workspaces.invitations(parse(IdParams, req.params).id, userId(req)));

  app.post('/workspaces/:id/invitations', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const body = parse(z.object({ emails: z.array(z.string().max(254)).min(1).max(100), role: RoleSchema }), req.body);
    return svc.workspaces.invite(parse(IdParams, req.params).id, userId(req), body.emails, body.role, meta(req));
  });

  app.delete('/workspaces/:id/invitations/:invitationId', async (req, reply) => {
    const p = parse(z.object({ id: z.string().max(64), invitationId: z.string().max(64) }), req.params);
    await svc.workspaces.revokeInvitation(p.id, userId(req), p.invitationId, meta(req));
    return reply.status(204).send();
  });

  app.post('/invitations/:token/accept', async (req) => {
    const { token } = parse(z.object({ token: z.string().min(10).max(200) }), req.params);
    return svc.workspaces.acceptInvitation(token, userId(req), meta(req));
  });
}
