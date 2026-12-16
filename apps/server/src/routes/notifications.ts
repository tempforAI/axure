import type { FastifyInstance } from 'fastify';
import { NOTIFICATION_EVENTS, type NotificationEvent } from '@prototyle/api';
import { z } from 'zod';
import { parse, userId, type RouteDeps } from './helpers';

const Pref = z.object({ inApp: z.boolean(), email: z.boolean() });

export async function notificationRoutes(app: FastifyInstance, { svc }: RouteDeps) {
  app.get('/notifications', async (req) => {
    const q = parse(z.object({ unread: z.enum(['true', 'false']).optional(), cursor: z.string().max(200).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }), req.query);
    return svc.notifications.list(userId(req), { unread: q.unread === 'true', cursor: q.cursor, limit: q.limit });
  });

  app.post('/notifications/read', async (req) => {
    const body = parse(z.union([z.object({ all: z.literal(true) }), z.object({ ids: z.array(z.string().max(64)).max(1000) })]), req.body);
    await svc.notifications.markRead(userId(req), 'all' in body ? 'all' : body.ids);
    return { ok: true as const };
  });

  app.get('/notifications/preferences', async (req) => svc.notifications.preferences(userId(req)));

  app.put('/notifications/preferences', async (req) => {
    const body = parse(
      z.object({
        events: z.record(z.string(), Pref).refine((r) => Object.keys(r).every((k) => NOTIFICATION_EVENTS.includes(k as NotificationEvent)), 'unknown event'),
        emailDigest: z.enum(['off', 'hourly', 'daily']),
      }),
      req.body,
    );
    return svc.notifications.setPreferences(userId(req), body as never);
  });
}
