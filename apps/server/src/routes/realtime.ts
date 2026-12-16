import type { FastifyInstance } from 'fastify';
import { planHas, roleAtLeast, type ClientMessage, type ServerMessage } from '@prototyle/api';
import { newId } from '../lib/crypto';
import { HttpError } from '../lib/errors';
import type { RealtimeClient } from '../realtime/hub';
import type { RouteDeps } from './helpers';

/**
 * Realtime collaboration over WebSocket (`/api/v1/realtime?token=<access token>`).
 * Rooms are per project; patches are applied to the stored document in a transaction,
 * serialised per project, logged for catch-up and broadcast to the other clients.
 */
export async function realtimeRoutes(app: FastifyInstance, { svc }: RouteDeps) {
  app.get('/realtime', { websocket: true }, (socket, req) => {
    const send = (m: ServerMessage) => {
      if (socket.readyState === 1) socket.send(JSON.stringify(m));
    };
    // Messages for a room are held back until its `joined` message has been sent.
    const joining = new Map<string, ServerMessage[]>();
    let client: RealtimeClient | null = null;
    let user: { id: string } | null = null;

    // Listeners are attached synchronously so no early message is lost while authenticating.
    const ready = (async () => {
      const token = (req.query as { token?: string }).token;
      const claims = token ? await svc.auth.authenticate(token) : null;
      const row = claims ? await svc.users.get(claims.userId) : null;
      if (!claims || !row) {
        send({ type: 'error', message: 'unauthorized' });
        socket.close(4401, 'unauthorized');
        return;
      }
      user = row;
      client = {
        id: newId(12),
        userId: row.id,
        name: row.name,
        avatarUrl: row.avatar_url,
        rooms: new Set(),
        send(m) {
          const pid = 'projectId' in m ? m.projectId : null;
          const buf = pid ? joining.get(pid) : undefined;
          if (buf) buf.push(m);
          else send(m);
        },
      };
      if (socket.readyState === 1) svc.hub.register(client);
    })();

    let alive = true;
    socket.on('pong', () => (alive = true));
    const heartbeat = setInterval(() => {
      if (!alive) return socket.terminate();
      alive = false;
      socket.ping();
    }, 30_000);
    heartbeat.unref();

    const handle = async (msg: ClientMessage, client: RealtimeClient, user: { id: string }) => {
      switch (msg.type) {
        case 'ping':
          return send({ type: 'pong' });
        case 'join': {
          const projectId = String(msg.projectId ?? '');
          let access;
          try {
            access = await svc.projects.access(projectId, user.id, 'viewer');
          } catch {
            return send({ type: 'error', message: `cannot join ${projectId}: not found` });
          }
          if (client.rooms.has(projectId)) svc.hub.leave(client, projectId);
          joining.set(projectId, []);
          const { peers } = svc.hub.join(client, projectId);
          try {
            const { revision, catchUp } = await svc.projects.catchUp(projectId, Number(msg.revision));
            send({ type: 'joined', projectId, revision, clientId: client.id, peers, catchUp });
            const buffered = joining.get(projectId) ?? [];
            joining.delete(projectId);
            for (const m of buffered) if (m.type !== 'patch' || m.revision > revision) send(m);
          } catch (err) {
            joining.delete(projectId);
            svc.hub.leave(client, projectId);
            throw err;
          }
          return;
        }
        case 'leave':
          return svc.hub.leave(client, msg.projectId);
        case 'presence': {
          if (!client.rooms.has(msg.projectId)) return;
          const p = msg.presence ?? ({} as never);
          svc.hub.updatePresence(client, msg.projectId, {
            pageId: typeof p.pageId === 'string' ? p.pageId : null,
            cursor: p.cursor && Number.isFinite(p.cursor.x) && Number.isFinite(p.cursor.y) ? { x: p.cursor.x, y: p.cursor.y } : null,
            selection: Array.isArray(p.selection) ? p.selection.filter((s): s is string => typeof s === 'string') : [],
          });
          return;
        }
        case 'patch': {
          const { projectId, opId } = msg;
          const reject = (reason: string) => send({ type: 'reject', projectId, opId, reason });
          if (!client.rooms.has(projectId)) return reject('not_joined');
          try {
            // Re-check the role: it may have changed since joining.
            const { role, row } = await svc.projects.access(projectId, user.id, 'viewer');
            if (!roleAtLeast(role, 'editor')) return reject('forbidden');
            const ent = await svc.entitlements.get(row.workspace_id);
            if (!planHas(ent.plan, 'realtime')) return reject('plan_limit');
            const { revision } = await svc.projects.applyPatches(projectId, user.id, client.id, msg.baseRevision, msg.patches);
            send({ type: 'ack', projectId, opId, revision });
            await svc.hub.publishProject(projectId, { type: 'patch', projectId, revision, patches: msg.patches, fromClientId: client.id, userId: user.id }, client.id);
          } catch (err) {
            if (err instanceof HttpError) return reject(err.code);
            req.log.error({ err, projectId }, 'realtime patch failed');
            return reject('server_error');
          }
          return;
        }
        default:
          return send({ type: 'error', message: 'unknown message type' });
      }
    };

    // Process messages in order per connection.
    let chain: Promise<void> = ready.catch((err) => {
      req.log.error({ err }, 'realtime auth failed');
      socket.close(1011, 'server error');
    });
    socket.on('message', (data: Buffer) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(data.toString('utf8')) as ClientMessage;
      } catch {
        return send({ type: 'error', message: 'invalid JSON' });
      }
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return send({ type: 'error', message: 'invalid message' });
      chain = chain.then(() => (client && user ? handle(msg, client, user) : undefined)).catch((err) => {
        req.log.error({ err }, 'realtime message failed');
        send({ type: 'error', message: 'internal error' });
      });
    });

    socket.on('close', () => {
      clearInterval(heartbeat);
      void ready.finally(() => {
        if (client) svc.hub.unregister(client);
      });
    });
  });
}
