import type { Presence, ServerMessage } from '@prototyle/api';
import { newId } from '../lib/crypto';
import type { PubSub } from './pubsub';

export interface RealtimeClient {
  id: string;
  userId: string;
  name: string;
  avatarUrl: string | null;
  send(msg: ServerMessage): void;
  rooms: Set<string>;
}

interface ProjectEnvelope {
  origin: string;
  except?: string;
  msg: ServerMessage;
}

const COLORS = ['#f54a45', '#ff8800', '#ffc60a', '#34c724', '#14c0ff', '#3370ff', '#7f3bf5', '#f14bc4', '#00b2a9', '#8f959e', '#d83931', '#2f6bff'];

/**
 * Registry of connected realtime clients on this instance plus fan-out through a PubSub so that
 * several server instances can share rooms. Presence is cached from the messages seen on each room.
 */
export class RealtimeHub {
  readonly instanceId = newId(8);
  private clients = new Map<string, RealtimeClient>();
  private rooms = new Map<string, Set<RealtimeClient>>();
  private byUser = new Map<string, Set<RealtimeClient>>();
  private presence = new Map<string, Map<string, Presence>>();
  private unsubs = new Map<string, () => void>();

  constructor(private pubsub: PubSub) {}

  get size(): number {
    return this.clients.size;
  }

  register(client: RealtimeClient): void {
    this.clients.set(client.id, client);
    let set = this.byUser.get(client.userId);
    if (!set) {
      this.byUser.set(client.userId, (set = new Set()));
      this.unsubs.set(`user:${client.userId}`, this.pubsub.subscribe(`user:${client.userId}`, (m) => this.deliverUser(client.userId, m as ServerMessage)));
    }
    set.add(client);
  }

  unregister(client: RealtimeClient): void {
    for (const projectId of [...client.rooms]) this.leave(client, projectId);
    this.clients.delete(client.id);
    const set = this.byUser.get(client.userId);
    if (set) {
      set.delete(client);
      if (!set.size) {
        this.byUser.delete(client.userId);
        this.unsubs.get(`user:${client.userId}`)?.();
        this.unsubs.delete(`user:${client.userId}`);
      }
    }
  }

  /** Add the client to a room and return its presence plus the presences of the others. */
  join(client: RealtimeClient, projectId: string): { self: Presence; peers: Presence[] } {
    let room = this.rooms.get(projectId);
    if (!room) {
      this.rooms.set(projectId, (room = new Set()));
      this.unsubs.set(`project:${projectId}`, this.pubsub.subscribe(`project:${projectId}`, (m) => this.deliverProject(projectId, m as ProjectEnvelope)));
    }
    room.add(client);
    client.rooms.add(projectId);
    const cache = this.presenceMap(projectId);
    const peers = [...cache.values()].filter((p) => p.clientId !== client.id);
    const used = new Set(peers.map((p) => p.color));
    const color = COLORS.find((c) => !used.has(c)) ?? COLORS[cache.size % COLORS.length]!;
    const self: Presence = { clientId: client.id, userId: client.userId, name: client.name, avatarUrl: client.avatarUrl, color, pageId: null, cursor: null, selection: [] };
    cache.set(client.id, self);
    void this.publishProject(projectId, { type: 'presence', projectId, presence: self }, client.id);
    return { self, peers };
  }

  leave(client: RealtimeClient, projectId: string): void {
    const room = this.rooms.get(projectId);
    client.rooms.delete(projectId);
    if (!room) return;
    room.delete(client);
    this.presence.get(projectId)?.delete(client.id);
    void this.publishProject(projectId, { type: 'peer-left', projectId, clientId: client.id }, client.id);
    if (!room.size) {
      this.rooms.delete(projectId);
      this.presence.delete(projectId);
      this.unsubs.get(`project:${projectId}`)?.();
      this.unsubs.delete(`project:${projectId}`);
    }
  }

  updatePresence(client: RealtimeClient, projectId: string, patch: Pick<Presence, 'pageId' | 'cursor' | 'selection'>): Presence | null {
    const cache = this.presenceMap(projectId);
    const current = cache.get(client.id);
    if (!current) return null;
    const next: Presence = { ...current, pageId: patch.pageId ?? null, cursor: patch.cursor ?? null, selection: Array.isArray(patch.selection) ? patch.selection.slice(0, 500) : [] };
    cache.set(client.id, next);
    void this.publishProject(projectId, { type: 'presence', projectId, presence: next }, client.id);
    return next;
  }

  /** Broadcast to everyone in a project room (on all instances), optionally excluding one client. */
  publishProject(projectId: string, msg: ServerMessage, exceptClientId?: string): Promise<void> {
    const env: ProjectEnvelope = { origin: this.instanceId, except: exceptClientId, msg };
    return this.pubsub.publish(`project:${projectId}`, env);
  }

  /** Send to every connection of a user (on all instances). */
  publishUser(userId: string, msg: ServerMessage): Promise<void> {
    return this.pubsub.publish(`user:${userId}`, msg);
  }

  /** Users with at least one connection in the room on this instance. */
  localRoomUsers(projectId: string): string[] {
    return [...new Set([...(this.rooms.get(projectId) ?? [])].map((c) => c.userId))];
  }

  closeAll(): void {
    for (const c of [...this.clients.values()]) this.unregister(c);
  }

  private presenceMap(projectId: string): Map<string, Presence> {
    let m = this.presence.get(projectId);
    if (!m) this.presence.set(projectId, (m = new Map()));
    return m;
  }

  private deliverProject(projectId: string, env: ProjectEnvelope): void {
    const { msg } = env;
    if (env.origin !== this.instanceId) {
      // Keep the presence cache in sync with peers on other instances.
      if (msg.type === 'presence') this.presenceMap(projectId).set(msg.presence.clientId, msg.presence);
      if (msg.type === 'peer-left') this.presence.get(projectId)?.delete(msg.clientId);
    }
    for (const c of this.rooms.get(projectId) ?? []) {
      if (c.id !== env.except) c.send(msg);
    }
  }

  private deliverUser(userId: string, msg: ServerMessage): void {
    for (const c of this.byUser.get(userId) ?? []) c.send(msg);
  }
}
