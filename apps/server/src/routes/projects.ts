import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { IdParams, meta, parse, userId, type RouteDeps } from './helpers';

export async function projectRoutes(app: FastifyInstance, { svc }: RouteDeps) {
  app.get('/workspaces/:id/projects', async (req) => {
    const q = parse(z.object({ q: z.string().max(200).optional(), cursor: z.string().max(200).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }), req.query);
    return svc.projects.list(parse(IdParams, req.params).id, userId(req), q);
  });

  app.post('/workspaces/:id/projects', async (req) => {
    const body = parse(z.object({ project: z.unknown() }), req.body);
    return svc.projects.create(parse(IdParams, req.params).id, userId(req), body.project);
  });

  app.get('/projects/:id', async (req) => svc.projects.get(parse(IdParams, req.params).id, userId(req)));

  app.put('/projects/:id', async (req) => {
    const body = parse(z.object({ project: z.unknown(), baseRevision: z.number().int().min(0), thumbnail: z.string().max(2_000_000).nullable().optional() }), req.body);
    return svc.projects.save(parse(IdParams, req.params).id, userId(req), body as never);
  });

  app.patch('/projects/:id', async (req) => {
    const body = parse(z.object({ name: z.string().max(200).optional(), description: z.string().max(5000).optional(), workspaceId: z.string().max(64).optional() }), req.body);
    return svc.projects.updateMeta(parse(IdParams, req.params).id, userId(req), body, meta(req));
  });

  app.delete('/projects/:id', async (req, reply) => {
    await svc.projects.remove(parse(IdParams, req.params).id, userId(req), meta(req));
    return reply.status(204).send();
  });

  app.post('/projects/:id/duplicate', async (req) => svc.projects.duplicate(parse(IdParams, req.params).id, userId(req)));

  app.get('/projects/:id/versions', async (req) => svc.projects.versions(parse(IdParams, req.params).id, userId(req)));

  app.post('/projects/:id/versions', async (req) => {
    const body = parse(z.object({ label: z.string().trim().min(1).max(200) }), req.body);
    return svc.projects.createVersion(parse(IdParams, req.params).id, userId(req), body.label);
  });

  app.get('/projects/:id/versions/:versionId', async (req) => {
    const p = parse(z.object({ id: z.string().max(64), versionId: z.string().max(64) }), req.params);
    return svc.projects.version(p.id, userId(req), p.versionId);
  });

  app.post('/projects/:id/versions/:versionId/restore', async (req) => {
    const p = parse(z.object({ id: z.string().max(64), versionId: z.string().max(64) }), req.params);
    return svc.projects.restore(p.id, userId(req), p.versionId);
  });

  app.get('/projects/:id/mentionable', async (req) => {
    const q = parse(z.object({ q: z.string().max(100).optional() }), req.query);
    return svc.projects.mentionable(parse(IdParams, req.params).id, userId(req), q.q ?? '');
  });
}
