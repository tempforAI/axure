import { NOTIFICATION_EVENTS, type AppNotification, type NotificationEvent, type NotificationPreferences, type Page, type Role } from '@prototyle/api';
import type { Ctx } from '../context';
import { newId } from '../lib/crypto';
import { badRequest } from '../lib/errors';
import { mailLayout } from '../lib/mailer';
import { isoNN } from '../lib/time';
import type { Services } from './index';

export interface EmitInput {
  event: NotificationEvent;
  workspaceId: string | null;
  projectId?: string | null;
  actorId?: string | null;
  /** Display name when the actor has no account (guest commenters). */
  actorName?: string;
  title: string;
  body: string;
  link: string | null;
  /** Explicit recipients; otherwise derived from the event. */
  recipients?: string[];
  exclude?: string[];
}

/** Message as delivered to connectors. */
export interface EventMessage {
  id: string;
  event: NotificationEvent;
  title: string;
  body: string;
  link: string | null;
  workspaceId: string | null;
  workspaceName: string | null;
  projectId: string | null;
  projectName: string | null;
  actorName: string | null;
  createdAt: string;
}

const EMAIL_DEFAULT: NotificationEvent[] = ['comment.mentioned', 'comment.replied', 'member.joined', 'billing.paid', 'billing.failed', 'billing.expiring'];
const IN_APP_OFF: NotificationEvent[] = ['project.updated'];

/** Who hears about an event when no explicit recipients are given. */
const AUDIENCE: Record<NotificationEvent, Role | null> = {
  'comment.created': 'viewer',
  'comment.replied': null,
  'comment.mentioned': null,
  'comment.resolved': null,
  'project.published': 'viewer',
  'project.updated': 'editor',
  'member.invited': 'admin',
  'member.joined': 'admin',
  'billing.paid': 'admin',
  'billing.failed': 'admin',
  'billing.expiring': 'admin',
};

export function defaultPreferences(): NotificationPreferences {
  const events = {} as NotificationPreferences['events'];
  for (const e of NOTIFICATION_EVENTS) events[e] = { inApp: !IN_APP_OFF.includes(e), email: EMAIL_DEFAULT.includes(e) };
  return { events, emailDigest: 'off' };
}

interface NotificationRow {
  id: string;
  user_id: string;
  event: NotificationEvent;
  title: string;
  body: string;
  link: string | null;
  actor_id: string | null;
  actor_name: string | null;
  actor_avatar: string | null;
  workspace_id: string | null;
  project_id: string | null;
  read_at: Date | null;
  created_at: Date;
}

function toNotification(r: NotificationRow): AppNotification {
  return {
    id: r.id,
    event: r.event,
    title: r.title,
    body: r.body,
    link: r.link,
    read: !!r.read_at,
    createdAt: isoNN(r.created_at),
    actor: r.actor_id || r.actor_name ? { id: r.actor_id, name: r.actor_name ?? '', avatarUrl: r.actor_avatar } : null,
    workspaceId: r.workspace_id,
    projectId: r.project_id,
  };
}

export class NotificationService {
  private pending = new Set<Promise<unknown>>();

  constructor(
    private ctx: Ctx,
    private svc: Services,
  ) {}

  /** Wait for in-flight deliveries (tests, graceful shutdown). */
  async flush(): Promise<void> {
    while (this.pending.size) await Promise.allSettled([...this.pending]);
  }

  track<T>(p: Promise<T>): Promise<T> {
    this.pending.add(p);
    void p.finally(() => this.pending.delete(p)).catch(() => undefined);
    return p;
  }

  /** Fan an event out to in-app notifications, email, realtime and connectors. Never throws. */
  emit(input: EmitInput): Promise<void> {
    return this.track(
      this.doEmit(input).catch((err) => {
        this.ctx.log.error({ err, event: input.event }, 'notification emit failed');
      }),
    );
  }

  private async doEmit(input: EmitInput): Promise<void> {
    const actor = input.actorId ? await this.svc.users.get(input.actorId) : null;
    const actorName = actor?.name ?? input.actorName ?? null;
    let recipients = input.recipients;
    if (!recipients) {
      const min = AUDIENCE[input.event];
      recipients = min && input.workspaceId ? await this.svc.workspaces.memberIds(input.workspaceId, min) : [];
    }
    const exclude = new Set([...(input.exclude ?? []), ...(input.actorId ? [input.actorId] : [])]);
    const targets = [...new Set(recipients)].filter((id) => !exclude.has(id));

    for (const userId of targets) {
      const prefs = await this.preferences(userId);
      const p = prefs.events[input.event] ?? { inApp: true, email: false };
      if (!p.inApp && !p.email) continue;
      const user = await this.svc.users.get(userId);
      if (!user) continue;
      const wantsEmail = p.email && !!user.email && user.email_verified;
      const id = newId();
      const row = (await this.ctx.db.one<NotificationRow>(
        `INSERT INTO notifications (id, user_id, event, title, body, link, actor_id, actor_name, actor_avatar, workspace_id, project_id, in_app, email_pending)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *`,
        [id, userId, input.event, input.title.slice(0, 500), input.body.slice(0, 2000), input.link, input.actorId ?? null, actorName, actor?.avatar_url ?? null, input.workspaceId, input.projectId ?? null, p.inApp, wantsEmail && prefs.emailDigest !== 'off'],
      ))!;
      if (p.inApp) await this.svc.hub.publishUser(userId, { type: 'notification', notification: toNotification(row) });
      if (wantsEmail && prefs.emailDigest === 'off') {
        const mail = mailLayout({ title: input.title, lines: [input.body].filter(Boolean), action: input.link ? { label: 'Open in Prototyle / 在 Prototyle 中打开', url: input.link } : undefined, footer: 'Change which emails you get in Prototyle → Settings → Notifications.' });
        await this.svc.mail.send({ to: user.email!, subject: input.title, ...mail });
        await this.ctx.db.exec('UPDATE notifications SET emailed_at = now() WHERE id = $1', [id]);
      }
    }

    if (input.workspaceId) {
      const names = await this.ctx.db.one<{ ws: string | null; project: string | null }>(
        'SELECT (SELECT name FROM workspaces WHERE id = $1) AS ws, (SELECT name FROM projects WHERE id = $2) AS project',
        [input.workspaceId, input.projectId ?? null],
      );
      const message: EventMessage = {
        id: newId(),
        event: input.event,
        title: input.title,
        body: input.body,
        link: input.link,
        workspaceId: input.workspaceId,
        workspaceName: names?.ws ?? null,
        projectId: input.projectId ?? null,
        projectName: names?.project ?? null,
        actorName,
        createdAt: this.ctx.now().toISOString(),
      };
      await this.svc.connectors.dispatch(message);
    }
  }

  async list(userId: string, opts: { unread?: boolean; cursor?: string; limit?: number }): Promise<Page<AppNotification> & { unread: number }> {
    const limit = Math.min(Math.max(opts.limit ?? 30, 1), 100);
    let cAt: string | null = null;
    let cId: string | null = null;
    if (opts.cursor) {
      const [at, id] = Buffer.from(opts.cursor, 'base64url').toString('utf8').split('|');
      if (at && id && !Number.isNaN(Date.parse(at))) [cAt, cId] = [at, id];
    }
    const rows = await this.ctx.db.query<NotificationRow>(
      `SELECT * FROM notifications WHERE user_id = $1 AND in_app AND ($2::boolean IS NOT TRUE OR read_at IS NULL)
         AND ($3::timestamptz IS NULL OR (created_at, id) < ($3::timestamptz, $4::text))
       ORDER BY created_at DESC, id DESC LIMIT $5`,
      [userId, opts.unread ?? null, cAt, cId, limit + 1],
    );
    const unread = await this.ctx.db.one<{ n: number }>('SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND in_app AND read_at IS NULL', [userId]);
    const last = rows.length > limit ? rows[limit - 1]! : null;
    return {
      items: rows.slice(0, limit).map(toNotification),
      nextCursor: last ? Buffer.from(`${last.created_at.toISOString()}|${last.id}`).toString('base64url') : null,
      unread: Number(unread?.n ?? 0),
    };
  }

  async markRead(userId: string, ids: string[] | 'all'): Promise<void> {
    if (ids === 'all') await this.ctx.db.exec('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [userId]);
    else await this.ctx.db.exec('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND id = ANY($2) AND read_at IS NULL', [userId, ids.slice(0, 1000)]);
  }

  async preferences(userId: string): Promise<NotificationPreferences> {
    const row = await this.ctx.db.one<{ prefs: Partial<NotificationPreferences> }>('SELECT prefs FROM notification_preferences WHERE user_id = $1', [userId]);
    const def = defaultPreferences();
    if (!row) return def;
    return { events: { ...def.events, ...(row.prefs.events ?? {}) }, emailDigest: row.prefs.emailDigest ?? def.emailDigest };
  }

  async setPreferences(userId: string, prefs: NotificationPreferences): Promise<NotificationPreferences> {
    if (!['off', 'hourly', 'daily'].includes(prefs.emailDigest)) throw badRequest('emailDigest must be off, hourly or daily.');
    const def = defaultPreferences();
    const events = { ...def.events };
    for (const e of NOTIFICATION_EVENTS) {
      const v = prefs.events?.[e];
      if (v) events[e] = { inApp: !!v.inApp, email: !!v.email };
    }
    const clean: NotificationPreferences = { events, emailDigest: prefs.emailDigest };
    await this.ctx.db.exec(
      `INSERT INTO notification_preferences (user_id, prefs) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET prefs = $2, updated_at = now()`,
      [userId, JSON.stringify(clean)],
    );
    // Switching the digest off delivers nothing retroactively.
    if (clean.emailDigest === 'off') await this.ctx.db.exec('UPDATE notifications SET email_pending = false WHERE user_id = $1 AND email_pending', [userId]);
    return clean;
  }

  /** Send hourly/daily email digests that are due. */
  async sendDigests(): Promise<number> {
    const due = await this.ctx.db.query<{ user_id: string; digest: string }>(
      `SELECT p.user_id, p.prefs->>'emailDigest' AS digest FROM notification_preferences p
       WHERE p.prefs->>'emailDigest' IN ('hourly', 'daily')
         AND EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = p.user_id AND n.email_pending)
         AND (p.last_digest_at IS NULL OR p.last_digest_at < now() - CASE WHEN p.prefs->>'emailDigest' = 'daily' THEN interval '23 hours 50 minutes' ELSE interval '50 minutes' END)`,
    );
    let sent = 0;
    for (const d of due) {
      const user = await this.svc.users.get(d.user_id);
      const rows = await this.ctx.db.query<NotificationRow>('SELECT * FROM notifications WHERE user_id = $1 AND email_pending ORDER BY created_at LIMIT 100', [d.user_id]);
      if (user?.email && user.email_verified && rows.length) {
        const lines = rows.map((r) => `• ${r.title}${r.body ? ` — ${r.body.slice(0, 140)}` : ''}`);
        const mail = mailLayout({ title: `Your Prototyle ${d.digest} digest / 动态摘要`, lines, action: { label: 'Open Prototyle', url: this.ctx.config.publicAppUrl } });
        try {
          await this.svc.mail.send({ to: user.email, subject: `${rows.length} update${rows.length === 1 ? '' : 's'} in Prototyle`, ...mail });
          sent++;
        } catch (err) {
          this.ctx.log.error({ err }, 'digest mail failed');
          continue;
        }
      }
      await this.ctx.db.exec('UPDATE notifications SET email_pending = false, emailed_at = now() WHERE user_id = $1 AND email_pending AND id = ANY($2)', [d.user_id, rows.map((r) => r.id)]);
      await this.ctx.db.exec('UPDATE notification_preferences SET last_digest_at = now() WHERE user_id = $1', [d.user_id]);
    }
    return sent;
  }
}

