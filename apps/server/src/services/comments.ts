import { roleAtLeast, type Comment, type CreateCommentRequest, type NotificationEvent, type Role } from '@prototyle/api';
import type { Ctx } from '../context';
import { newId } from '../lib/crypto';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { iso, isoNN } from '../lib/time';
import type { Services } from './index';

interface CommentRow {
  id: string;
  project_id: string;
  share_id: string | null;
  page_id: string;
  widget_id: string | null;
  x: number | null;
  y: number | null;
  parent_id: string | null;
  body: string;
  mentions: string[];
  author_id: string | null;
  author_name: string;
  author_avatar: string | null;
  guest: boolean;
  number: number | null;
  reactions: Record<string, string[]>;
  resolved_at: Date | null;
  resolved_by: string | null;
  created_at: Date;
  updated_at: Date;
}

const SELECT = `SELECT c.*, COALESCE(u.name, c.author_name) AS author_name, u.avatar_url AS author_avatar FROM comments c LEFT JOIN users u ON u.id = c.author_id`;
const MAX_BODY = 10_000;

/** `@[Name](userId)` mention tokens. */
const MENTION_TOKEN = /@\[([^\]]{1,100})\]\(([A-Za-z0-9_-]{1,64})\)/g;
/** Bare `@userId` mentions (ids are 16 chars). */
const MENTION_ID = /(?:^|[\s(])@([A-Za-z0-9]{16})\b/g;

export function parseMentions(body: string): string[] {
  const ids = new Set<string>();
  for (const m of body.matchAll(MENTION_TOKEN)) ids.add(m[2]!);
  for (const m of body.matchAll(MENTION_ID)) ids.add(m[1]!);
  return [...ids];
}

export class CommentService {
  constructor(
    private ctx: Ctx,
    private svc: Services,
  ) {}

  toComment(r: CommentRow): Comment {
    return {
      id: r.id,
      projectId: r.project_id,
      shareId: r.share_id,
      pageId: r.page_id,
      widgetId: r.widget_id,
      x: r.x,
      y: r.y,
      parentId: r.parent_id,
      body: r.body,
      mentions: r.mentions,
      authorId: r.author_id,
      authorName: r.author_name,
      authorAvatar: r.author_avatar,
      createdAt: isoNN(r.created_at),
      updatedAt: isoNN(r.updated_at),
      resolved: !!r.resolved_at,
      resolvedBy: r.resolved_by,
      resolvedAt: iso(r.resolved_at),
      reactions: r.reactions ?? {},
      number: r.number,
    };
  }

  private async load(id: string): Promise<CommentRow> {
    const r = await this.ctx.db.one<CommentRow>(`${SELECT} WHERE c.id = $1`, [id]);
    if (!r) throw notFound('Comment');
    return r;
  }

  async list(projectId: string, userId: string, opts: { pageId?: string; resolved?: boolean }): Promise<Comment[]> {
    await this.svc.projects.access(projectId, userId, 'viewer');
    return this.query(projectId, null, opts);
  }

  private async query(projectId: string, shareId: string | null, opts: { pageId?: string; resolved?: boolean }): Promise<Comment[]> {
    const rows = await this.ctx.db.query<CommentRow>(
      `WITH threads AS (
         SELECT id FROM comments WHERE project_id = $1 AND parent_id IS NULL
           AND ($2::text IS NULL OR page_id = $2)
           AND ($3::boolean IS NULL OR (resolved_at IS NOT NULL) = $3)
           AND ($4::text IS NULL OR share_id = $4)
       )
       ${SELECT} WHERE c.id IN (SELECT id FROM threads) OR c.parent_id IN (SELECT id FROM threads)
       ORDER BY c.created_at, c.id`,
      [projectId, opts.pageId ?? null, opts.resolved ?? null, shareId],
    );
    return rows.map((r) => this.toComment(r));
  }

  async listForShare(slug: string, userId: string | null, shareToken: string | undefined): Promise<Comment[]> {
    const v = await this.svc.shares.authorize(slug, userId, shareToken);
    if (!v.share.allow_comments && !v.member) return [];
    // Members see every comment on the project; outside viewers see the ones made on this share.
    return this.query(v.share.project_id, v.member ? null : v.share.id, {});
  }

  async create(projectId: string, userId: string, req: CreateCommentRequest): Promise<Comment> {
    const { row: project } = await this.svc.projects.access(projectId, userId, 'commenter');
    const user = await this.svc.users.get(userId);
    return this.insert({ projectId, workspaceId: project.workspace_id, projectName: project.name, shareId: null, authorId: userId, authorName: user?.name ?? 'User', guest: false, req });
  }

  async createOnShare(slug: string, userId: string | null, shareToken: string | undefined, req: CreateCommentRequest): Promise<Comment> {
    const v = await this.svc.shares.authorize(slug, userId, shareToken);
    if (!v.share.allow_comments) throw forbidden('Comments are turned off for this prototype.', 'comments_disabled');
    if (v.member) {
      const role = (await this.svc.workspaces.role(v.share.workspace_id, userId!)) as Role;
      if (!roleAtLeast(role, 'commenter')) throw forbidden('Viewers cannot comment.');
    }
    let authorName: string;
    if (userId) authorName = (await this.svc.users.get(userId))?.name ?? 'User';
    else {
      if (v.share.access !== 'public') throw forbidden('Sign in to comment.', 'login_required');
      authorName = (req.guestName ?? '').trim().slice(0, 60);
      if (!authorName) throw badRequest('Enter your name to comment as a guest.', 'guest_name_required');
    }
    const project = (await this.ctx.db.one<{ name: string }>('SELECT name FROM projects WHERE id = $1', [v.share.project_id]))!;
    return this.insert({
      projectId: v.share.project_id,
      workspaceId: v.share.workspace_id,
      projectName: project.name,
      shareId: v.share.id,
      authorId: userId,
      authorName,
      guest: !userId,
      req,
      shareSlug: slug,
    });
  }

  private async insert(a: {
    projectId: string;
    workspaceId: string;
    projectName: string;
    shareId: string | null;
    authorId: string | null;
    authorName: string;
    guest: boolean;
    req: CreateCommentRequest;
    shareSlug?: string;
  }): Promise<Comment> {
    const body = (a.req.body ?? '').trim();
    if (!body) throw badRequest('Comment text is required.');
    if (body.length > MAX_BODY) throw badRequest('Comment is too long.');
    if (!a.req.pageId) throw badRequest('pageId is required.');
    // Only workspace members can be mentioned.
    const candidates = a.guest ? [] : parseMentions(body);
    const members = candidates.length ? new Set(await this.svc.workspaces.memberIds(a.workspaceId)) : new Set<string>();
    const mentions = candidates.filter((id) => members.has(id) && id !== a.authorId);

    const id = newId();
    const row = await this.ctx.db.tx(async (tx) => {
      let parent: CommentRow | null = null;
      if (a.req.parentId) {
        parent = await tx.one<CommentRow>('SELECT * FROM comments WHERE id = $1 AND project_id = $2', [a.req.parentId, a.projectId]);
        if (!parent) throw notFound('Parent comment');
        if (parent.parent_id) throw badRequest('Replies cannot be nested.');
      }
      let number: number | null = null;
      if (!parent) {
        await tx.exec('SELECT pg_advisory_xact_lock(hashtext($1))', [`pins:${a.projectId}:${a.req.pageId}`]);
        const r = await tx.one<{ n: number }>('SELECT COALESCE(max(number), 0) + 1 AS n FROM comments WHERE project_id = $1 AND page_id = $2 AND parent_id IS NULL', [a.projectId, a.req.pageId]);
        number = Number(r!.n);
      }
      await tx.exec(
        `INSERT INTO comments (id, project_id, share_id, page_id, widget_id, x, y, parent_id, body, mentions, author_id, author_name, guest, number)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [
          id,
          a.projectId,
          a.shareId,
          parent ? parent.page_id : a.req.pageId,
          parent ? null : (a.req.widgetId ?? null),
          parent ? null : finite(a.req.x),
          parent ? null : finite(a.req.y),
          parent?.id ?? null,
          body,
          mentions,
          a.authorId,
          a.authorName,
          a.guest,
          number,
        ],
      );
      return { parent };
    });
    const comment = this.toComment(await this.load(id));
    await this.broadcast(a.projectId, comment, 'created');

    const link = a.shareSlug ? `${this.svc.shares.url(a.shareSlug)}?comment=${id}` : `${this.ctx.config.publicAppUrl}/#/projects/${a.projectId}?page=${encodeURIComponent(comment.pageId)}&comment=${id}`;
    const excerpt = body.replace(MENTION_TOKEN, '@$1').slice(0, 280);
    const base = { workspaceId: a.workspaceId, projectId: a.projectId, actorId: a.authorId, actorName: a.authorName, body: excerpt, link };
    if (mentions.length) {
      void this.svc.notifications.emit({ ...base, event: 'comment.mentioned', title: `${a.authorName} mentioned you in ${a.projectName}`, recipients: mentions });
    }
    if (row.parent) {
      const participants = await this.participants(row.parent.id);
      void this.svc.notifications.emit({
        ...base,
        event: 'comment.replied',
        title: `${a.authorName} replied in ${a.projectName}`,
        recipients: participants.filter((p) => !mentions.includes(p)),
      });
    } else {
      void this.svc.notifications.emit({ ...base, event: 'comment.created', title: `${a.authorName} commented on ${a.projectName}`, exclude: mentions });
    }
    return comment;
  }

  /** Root author and everyone who replied in the thread. */
  private async participants(threadId: string): Promise<string[]> {
    const rows = await this.ctx.db.query<{ author_id: string }>('SELECT DISTINCT author_id FROM comments WHERE (id = $1 OR parent_id = $1) AND author_id IS NOT NULL', [threadId]);
    return rows.map((r) => r.author_id);
  }

  private async broadcast(projectId: string, comment: Comment, action: 'created' | 'updated' | 'deleted'): Promise<void> {
    await this.svc.hub.publishProject(projectId, { type: 'comment', projectId, comment, action });
  }

  async update(id: string, userId: string, bodyRaw: string): Promise<Comment> {
    const c = await this.load(id);
    await this.svc.projects.access(c.project_id, userId, 'commenter');
    if (c.author_id !== userId) throw forbidden('Only the author can edit a comment.');
    const body = (bodyRaw ?? '').trim();
    if (!body || body.length > MAX_BODY) throw badRequest('Comment text must be 1 to 10000 characters.');
    const project = await this.ctx.db.one<{ workspace_id: string }>('SELECT workspace_id FROM projects WHERE id = $1', [c.project_id]);
    const members = new Set(await this.svc.workspaces.memberIds(project!.workspace_id));
    const mentions = parseMentions(body).filter((m) => members.has(m) && m !== userId);
    await this.ctx.db.exec('UPDATE comments SET body = $2, mentions = $3, updated_at = now() WHERE id = $1', [id, body, mentions]);
    const updated = this.toComment(await this.load(id));
    await this.broadcast(c.project_id, updated, 'updated');
    const added = mentions.filter((m) => !c.mentions.includes(m));
    if (added.length) {
      void this.svc.notifications.emit({
        event: 'comment.mentioned',
        workspaceId: project!.workspace_id,
        projectId: c.project_id,
        actorId: userId,
        title: `${updated.authorName} mentioned you`,
        body: body.replace(MENTION_TOKEN, '@$1').slice(0, 280),
        link: `${this.ctx.config.publicAppUrl}/#/projects/${c.project_id}?comment=${id}`,
        recipients: added,
      });
    }
    return updated;
  }

  async remove(id: string, userId: string): Promise<void> {
    const c = await this.load(id);
    const { role } = await this.svc.projects.access(c.project_id, userId, 'viewer');
    if (c.author_id !== userId && !roleAtLeast(role, 'admin')) throw forbidden('Only the author or an admin can delete a comment.');
    await this.ctx.db.exec('DELETE FROM comments WHERE id = $1', [id]);
    await this.broadcast(c.project_id, this.toComment(c), 'deleted');
  }

  async resolve(id: string, userId: string, resolved: boolean): Promise<Comment> {
    const c = await this.load(id);
    const { row: project } = await this.svc.projects.access(c.project_id, userId, 'commenter');
    if (c.parent_id) throw badRequest('Resolve the thread, not a reply.');
    await this.ctx.db.exec('UPDATE comments SET resolved_at = $2, resolved_by = $3, updated_at = now() WHERE id = $1', [id, resolved ? this.ctx.now() : null, resolved ? userId : null]);
    const updated = this.toComment(await this.load(id));
    await this.broadcast(c.project_id, updated, 'updated');
    if (resolved && !c.resolved_at) {
      const user = await this.svc.users.get(userId);
      const event: NotificationEvent = 'comment.resolved';
      void this.svc.notifications.emit({
        event,
        workspaceId: project.workspace_id,
        projectId: c.project_id,
        actorId: userId,
        title: `${user?.name ?? 'Someone'} resolved a comment in ${project.name}`,
        body: c.body.replace(MENTION_TOKEN, '@$1').slice(0, 280),
        link: `${this.ctx.config.publicAppUrl}/#/projects/${c.project_id}?comment=${id}`,
        recipients: await this.participants(id),
      });
    }
    return updated;
  }

  async react(id: string, userId: string, emoji: string): Promise<Comment> {
    if (typeof emoji !== 'string' || !emoji || emoji.length > 32) throw badRequest('Invalid emoji.');
    const c = await this.load(id);
    await this.svc.projects.access(c.project_id, userId, 'commenter');
    await this.ctx.db.tx(async (tx) => {
      const cur = (await tx.one<{ reactions: Record<string, string[]> }>('SELECT reactions FROM comments WHERE id = $1 FOR UPDATE', [id]))!;
      const reactions = { ...(cur.reactions ?? {}) };
      const list = new Set(reactions[emoji] ?? []);
      if (list.has(userId)) list.delete(userId);
      else {
        if (Object.keys(reactions).length >= 50 && !reactions[emoji]) throw badRequest('Too many different reactions.');
        list.add(userId);
      }
      if (list.size) reactions[emoji] = [...list];
      else delete reactions[emoji];
      await tx.exec('UPDATE comments SET reactions = $2 WHERE id = $1', [id, JSON.stringify(reactions)]);
    });
    const updated = this.toComment(await this.load(id));
    await this.broadcast(c.project_id, updated, 'updated');
    return updated;
  }
}

function finite(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
