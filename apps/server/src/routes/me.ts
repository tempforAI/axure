import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { meta, parse, userId, type RouteDeps } from './helpers';

export async function meRoutes(app: FastifyInstance, { svc }: RouteDeps) {
  app.get('/me', async (req) => {
    const user = await svc.users.getUser(userId(req));
    if (!user) throw new Error('user missing');
    return user;
  });

  app.patch('/me', async (req) => {
    const body = parse(
      z.object({
        name: z.string().trim().min(1).max(100).optional(),
        avatarUrl: z.string().max(500_000).refine((v) => /^(https:\/\/|data:image\/(png|jpeg|webp|gif);base64,)/.test(v), 'avatarUrl must be https or an image data URL').nullable().optional(),
        locale: z.string().max(20).optional(),
      }),
      req.body,
    );
    const row = await svc.users.update(userId(req), body);
    return svc.users.toUser(row);
  });

  app.post('/me/password', { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req) => {
    const body = parse(z.object({ currentPassword: z.string().max(256).nullable().optional(), newPassword: z.string().max(256) }), req.body);
    await svc.auth.changePassword(userId(req), body.currentPassword ?? null, body.newPassword, meta(req), req.auth!.sessionId);
    return { ok: true as const };
  });

  app.delete('/me/providers/:provider', async (req, reply) => {
    const { provider } = parse(z.object({ provider: z.string().max(30) }), req.params);
    await svc.auth.unlinkProvider(userId(req), provider, meta(req));
    return reply.status(204).send();
  });

  app.get('/me/sessions', async (req) => svc.auth.sessions(userId(req), req.auth!.sessionId));

  app.delete('/me/sessions/:id', async (req, reply) => {
    const { id } = parse(z.object({ id: z.string().max(64) }), req.params);
    await svc.auth.revokeSession(userId(req), id, meta(req));
    return reply.status(204).send();
  });

  app.delete('/me', { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const body = parse(z.object({ password: z.string().max(256).optional() }), req.body ?? {});
    await svc.auth.deleteAccount(userId(req), body.password, meta(req));
    return reply.status(204).send();
  });
}
