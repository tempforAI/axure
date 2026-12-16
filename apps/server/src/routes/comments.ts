import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { IdParams, parse, userId, type RouteDeps } from './helpers';
import { CommentBody } from './shares';

export async function commentRoutes(app: FastifyInstance, { svc }: RouteDeps) {
  app.get('/projects/:id/comments', async (req) => {
    const q = parse(z.object({ pageId: z.string().max(64).optional(), resolved: z.enum(['true', 'false']).optional() }), req.query);
    return svc.comments.list(parse(IdParams, req.params).id, userId(req), { pageId: q.pageId, resolved: q.resolved === undefined ? undefined : q.resolved === 'true' });
  });

  app.post('/projects/:id/comments', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => svc.comments.create(parse(IdParams, req.params).id, userId(req), parse(CommentBody, req.body)));

  app.patch('/comments/:id', async (req) => svc.comments.update(parse(IdParams, req.params).id, userId(req), parse(z.object({ body: z.string().min(1).max(10_000) }), req.body).body));

  app.delete('/comments/:id', async (req, reply) => {
    await svc.comments.remove(parse(IdParams, req.params).id, userId(req));
    return reply.status(204).send();
  });

  app.post('/comments/:id/resolve', async (req) => svc.comments.resolve(parse(IdParams, req.params).id, userId(req), parse(z.object({ resolved: z.boolean() }), req.body).resolved));

  app.post('/comments/:id/reactions', async (req) => svc.comments.react(parse(IdParams, req.params).id, userId(req), parse(z.object({ emoji: z.string().min(1).max(32) }), req.body).emoji));
}
