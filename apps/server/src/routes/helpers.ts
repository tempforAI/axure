import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z, type ZodTypeAny } from 'zod';
import type { ReqMeta } from '../context';
import { HttpError, unauthorized } from '../lib/errors';
import type { AccessClaims } from '../lib/jwt';
import type { Services } from '../services';

declare module 'fastify' {
  interface FastifyRequest {
    auth: AccessClaims | null;
  }
  interface FastifyContextConfig {
    /** Accept the access token as `?token=` (links opened directly by the browser). */
    queryToken?: boolean;
  }
}

export type RouteDeps = { svc: Services };
export type RoutePlugin = (app: FastifyInstance, deps: RouteDeps) => void | Promise<void>;

export function meta(req: FastifyRequest): ReqMeta {
  const ua = req.headers['user-agent'];
  return { ip: req.ip ?? '', userAgent: typeof ua === 'string' ? ua : '' };
}

export function userId(req: FastifyRequest): string {
  if (!req.auth) throw unauthorized();
  return req.auth.userId;
}

export function parse<S extends ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data ?? {});
  if (!r.success) {
    const first = r.error.issues[0];
    const where = first?.path.length ? `${first.path.join('.')}: ` : '';
    throw new HttpError(400, 'validation_error', `${where}${first?.message ?? 'Invalid request.'}`, r.error.issues.map((i) => ({ path: i.path, message: i.message })));
  }
  return r.data;
}

/** Common params. */
export const IdParams = z.object({ id: z.string().min(1).max(64) });

export const noContent = (reply: FastifyReply) => reply.status(204).send();

/** Bearer or share token header helpers. */
export function shareToken(req: FastifyRequest): string | undefined {
  const v = req.headers['x-share-token'];
  return typeof v === 'string' && v ? v : undefined;
}

export const email = z.string().trim().toLowerCase().email().max(254);
