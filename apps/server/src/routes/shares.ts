import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { IdParams, meta, parse, shareToken, userId, type RouteDeps } from './helpers';

const ShareBody = z.object({
  name: z.string().max(200).optional(),
  access: z.enum(['public', 'workspace', 'invited']),
  invitedEmails: z.array(z.string().max(254)).max(500).optional(),
  password: z.string().max(128).nullable().optional(),
  expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
  allowComments: z.boolean().optional(),
  allowDownload: z.boolean().optional(),
  showNotes: z.boolean().optional(),
  showSitemap: z.boolean().optional(),
  startPageId: z.string().max(64).nullable().optional(),
});

const SlugParams = z.object({ slug: z.string().min(1).max(64) });

export async function shareRoutes(app: FastifyInstance, { svc }: RouteDeps) {
  app.get('/projects/:id/shares', async (req) => svc.shares.list(parse(IdParams, req.params).id, userId(req)));

  app.post('/projects/:id/shares', async (req) => svc.shares.create(parse(IdParams, req.params).id, userId(req), parse(ShareBody, req.body), meta(req)));

  app.patch('/shares/:id', async (req) => svc.shares.update(parse(IdParams, req.params).id, userId(req), parse(ShareBody.partial().extend({ republish: z.boolean().optional() }), req.body), meta(req)));

  app.delete('/shares/:id', async (req, reply) => {
    await svc.shares.remove(parse(IdParams, req.params).id, userId(req), meta(req));
    return reply.status(204).send();
  });

  // ---------------------------------------------------------------- public (optional sign-in)

  app.get('/public/shares/:slug', async (req) => svc.shares.info(parse(SlugParams, req.params).slug, req.auth?.userId ?? null));

  app.post('/public/shares/:slug/unlock', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const body = parse(z.object({ password: z.string().max(128) }), req.body);
    return svc.shares.unlock(parse(SlugParams, req.params).slug, body.password);
  });

  app.get('/public/shares/:slug/prototype', async (req) => svc.shares.prototype(parse(SlugParams, req.params).slug, req.auth?.userId ?? null, shareToken(req)));

  app.get('/public/shares/:slug/comments', async (req) => svc.comments.listForShare(parse(SlugParams, req.params).slug, req.auth?.userId ?? null, shareToken(req)));

  app.post('/public/shares/:slug/comments', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) =>
    svc.comments.createOnShare(parse(SlugParams, req.params).slug, req.auth?.userId ?? null, shareToken(req), parse(CommentBody, req.body)),
  );
}

export const CommentBody = z.object({
  pageId: z.string().min(1).max(64),
  widgetId: z.string().max(64).nullable().optional(),
  x: z.number().finite().nullable().optional(),
  y: z.number().finite().nullable().optional(),
  parentId: z.string().max(64).nullable().optional(),
  body: z.string().min(1).max(10_000),
  guestName: z.string().max(60).optional(),
});
