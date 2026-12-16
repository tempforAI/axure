import type { Project } from '@prototyle/core';
import { PLANS, planHas, withinLimit, type CreateShareRequest, type PublicShareInfo, type PublishedPrototype, type Share, type ShareAccess, type UpdateShareRequest } from '@prototyle/api';
import type { Ctx, ReqMeta } from '../context';
import { hashPassword, newSlug, verifyPassword } from '../lib/crypto';
import { badRequest, forbidden, HttpError, notFound, planFeature, planLimit, unauthorized } from '../lib/errors';
import { signPurposeToken, verifyPurposeToken } from '../lib/jwt';
import { iso, isoNN } from '../lib/time';
import type { Services } from './index';
import { normalizeEmail } from './users';

export interface ShareRow {
  id: string;
  project_id: string;
  workspace_id: string;
  slug: string;
  name: string;
  access: ShareAccess;
  invited_emails: string[];
  password_hash: string | null;
  password_version: number;
  expires_at: Date | null;
  allow_comments: boolean;
  allow_download: boolean;
  show_notes: boolean;
  show_sitemap: boolean;
  start_page_id: string | null;
  published_revision: number;
  published_at: Date;
  created_at: Date;
  views: number;
}

const COLS = 'id, project_id, workspace_id, slug, name, access, invited_emails, password_hash, password_version, expires_at, allow_comments, allow_download, show_notes, show_sitemap, start_page_id, published_revision, published_at, created_at, views';
const SHARE_TOKEN_TTL = 12 * 3600;

export interface ShareViewer {
  share: ShareRow;
  /** Logged-in user, if any. */
  userId: string | null;
  member: boolean;
}

export class ShareService {
  constructor(
    private ctx: Ctx,
    private svc: Services,
  ) {}

  url(slug: string): string {
    return `${this.ctx.config.publicAppUrl}/#/s/${slug}`;
  }

  toShare(r: ShareRow): Share {
    return {
      id: r.id,
      projectId: r.project_id,
      slug: r.slug,
      name: r.name,
      access: r.access,
      invitedEmails: r.invited_emails,
      hasPassword: !!r.password_hash,
      expiresAt: iso(r.expires_at),
      allowComments: r.allow_comments,
      allowDownload: r.allow_download,
      showNotes: r.show_notes,
      showSitemap: r.show_sitemap,
      startPageId: r.start_page_id,
      publishedRevision: r.published_revision,
      publishedAt: isoNN(r.published_at),
      createdAt: isoNN(r.created_at),
      views: Number(r.views),
      url: this.url(r.slug),
    };
  }

  async list(projectId: string, userId: string): Promise<Share[]> {
    await this.svc.projects.access(projectId, userId, 'viewer');
    const rows = await this.ctx.db.query<ShareRow>(`SELECT ${COLS} FROM shares WHERE project_id = $1 ORDER BY created_at DESC`, [projectId]);
    return rows.map((r) => this.toShare(r));
  }

  private async gate(workspaceId: string, req: Partial<CreateShareRequest>): Promise<void> {
    const ent = await this.svc.entitlements.get(workspaceId);
    if (req.password && !planHas(ent.plan, 'passwordShare')) throw planFeature('password-protected sharing');
    if (req.expiresAt && !planHas(ent.plan, 'shareExpiry')) throw planFeature('expiring links');
    if (req.expiresAt && Number.isNaN(Date.parse(req.expiresAt))) throw badRequest('expiresAt must be an ISO date.');
    if (req.password !== undefined && req.password !== null && (req.password.length < 4 || req.password.length > 128)) throw badRequest('Share passwords need 4 to 128 characters.', 'weak_password');
  }

  async create(projectId: string, userId: string, req: CreateShareRequest, meta: ReqMeta): Promise<Share> {
    const { row: project } = await this.svc.projects.access(projectId, userId, 'editor');
    await this.gate(project.workspace_id, req);
    const doc = (await this.ctx.db.one<{ document: Project; revision: number }>('SELECT document, revision FROM projects WHERE id = $1', [projectId]))!;
    const passwordHash = req.password ? await hashPassword(req.password) : null;
    const invited = [...new Set((req.invitedEmails ?? []).map(normalizeEmail).filter((e) => e.includes('@')))].slice(0, 500);
    const row = await this.ctx.db.tx(async (tx) => {
      await tx.exec('SELECT pg_advisory_xact_lock(hashtext($1))', [`shares:${project.workspace_id}`]);
      const ent = await this.svc.entitlements.get(project.workspace_id, tx);
      const limit = PLANS[ent.plan].limits.shares;
      const n = await tx.one<{ n: number }>('SELECT count(*)::int AS n FROM shares WHERE workspace_id = $1', [project.workspace_id]);
      if (!withinLimit(limit, Number(n?.n ?? 0))) throw planLimit(`The ${PLANS[ent.plan].name} plan includes ${limit} published prototypes. Upgrade or remove an old link.`, { limit: 'shares', value: limit });
      return (await tx.one<ShareRow>(
        `INSERT INTO shares (id, project_id, workspace_id, slug, name, access, invited_emails, password_hash, expires_at, allow_comments, allow_download, show_notes, show_sitemap, start_page_id, snapshot, published_revision, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING ${COLS}`,
        [
          newSlug(16),
          projectId,
          project.workspace_id,
          newSlug(10),
          (req.name?.trim() || doc.document.name || 'Prototype').slice(0, 200),
          req.access,
          invited,
          passwordHash,
          req.expiresAt ?? null,
          req.allowComments ?? true,
          req.allowDownload ?? false,
          req.showNotes ?? true,
          req.showSitemap ?? true,
          req.startPageId ?? null,
          JSON.stringify(doc.document),
          doc.revision,
          userId,
        ],
      ))!;
    });
    await this.svc.audit.log({ workspaceId: project.workspace_id, actorId: userId, action: 'share.create', targetType: 'share', targetId: row.id, metadata: { projectId, access: row.access, password: !!passwordHash }, meta });
    await this.notifyPublished(row, userId, doc.document.name);
    return this.toShare(row);
  }

  private async notifyPublished(row: ShareRow, userId: string, projectName: string): Promise<void> {
    const user = await this.svc.users.get(userId);
    void this.svc.notifications.emit({
      event: 'project.published',
      workspaceId: row.workspace_id,
      projectId: row.project_id,
      actorId: userId,
      title: `${user?.name ?? 'Someone'} published ${projectName}`,
      body: `Revision ${row.published_revision} is live at ${this.url(row.slug)}`,
      link: this.url(row.slug),
    });
  }

  private async ownShare(shareId: string, userId: string): Promise<ShareRow> {
    const row = await this.ctx.db.one<ShareRow>(`SELECT ${COLS} FROM shares WHERE id = $1`, [shareId]);
    if (!row) throw notFound('Share');
    await this.svc.projects.access(row.project_id, userId, 'editor');
    return row;
  }

  async update(shareId: string, userId: string, req: UpdateShareRequest, meta: ReqMeta): Promise<Share> {
    const row = await this.ownShare(shareId, userId);
    await this.gate(row.workspace_id, req);
    const sets: string[] = [];
    const vals: unknown[] = [shareId];
    const set = (col: string, v: unknown) => {
      vals.push(v);
      sets.push(`${col} = $${vals.length}`);
    };
    if (req.name !== undefined) set('name', req.name.trim().slice(0, 200) || row.name);
    if (req.access !== undefined) set('access', req.access);
    if (req.invitedEmails !== undefined) set('invited_emails', [...new Set(req.invitedEmails.map(normalizeEmail).filter((e) => e.includes('@')))].slice(0, 500));
    if (req.password !== undefined) {
      set('password_hash', req.password ? await hashPassword(req.password) : null);
      sets.push('password_version = password_version + 1');
    }
    if (req.expiresAt !== undefined) set('expires_at', req.expiresAt);
    if (req.allowComments !== undefined) set('allow_comments', req.allowComments);
    if (req.allowDownload !== undefined) set('allow_download', req.allowDownload);
    if (req.showNotes !== undefined) set('show_notes', req.showNotes);
    if (req.showSitemap !== undefined) set('show_sitemap', req.showSitemap);
    if (req.startPageId !== undefined) set('start_page_id', req.startPageId);
    let projectName: string | null = null;
    if (req.republish) {
      const doc = (await this.ctx.db.one<{ document: Project; revision: number }>('SELECT document, revision FROM projects WHERE id = $1', [row.project_id]))!;
      set('snapshot', JSON.stringify(doc.document));
      set('published_revision', doc.revision);
      sets.push('published_at = now()');
      projectName = doc.document.name;
    }
    const updated = sets.length ? (await this.ctx.db.one<ShareRow>(`UPDATE shares SET ${sets.join(', ')} WHERE id = $1 RETURNING ${COLS}`, vals))! : row;
    await this.svc.audit.log({
      workspaceId: row.workspace_id,
      actorId: userId,
      action: req.republish ? 'share.republish' : 'share.update',
      targetType: 'share',
      targetId: shareId,
      metadata: { access: updated.access, passwordChanged: req.password !== undefined },
      meta,
    });
    if (projectName !== null) await this.notifyPublished(updated, userId, projectName);
    return this.toShare(updated);
  }

  async remove(shareId: string, userId: string, meta: ReqMeta): Promise<void> {
    const row = await this.ownShare(shareId, userId);
    await this.ctx.db.exec('DELETE FROM shares WHERE id = $1', [shareId]);
    await this.svc.audit.log({ workspaceId: row.workspace_id, actorId: userId, action: 'share.delete', targetType: 'share', targetId: shareId, metadata: { slug: row.slug }, meta });
  }

  // ------------------------------------------------------------ public access

  async bySlug(slug: string): Promise<ShareRow> {
    const row = typeof slug === 'string' && slug.length <= 64 ? await this.ctx.db.one<ShareRow>(`SELECT ${COLS} FROM shares WHERE slug = $1`, [slug]) : null;
    if (!row) throw notFound('Prototype');
    return row;
  }

  private expired(r: ShareRow): boolean {
    return !!r.expires_at && r.expires_at.getTime() <= this.ctx.now().getTime();
  }

  /** Who may see the share and what is still missing (login, password). */
  private async evaluate(row: ShareRow, userId: string | null, shareToken: string | undefined): Promise<{ member: boolean; needsLogin: boolean; needsPassword: boolean; allowed: boolean }> {
    const member = userId ? !!(await this.svc.workspaces.role(row.workspace_id, userId)) : false;
    let allowedByAccess = row.access === 'public' || member;
    if (!allowedByAccess && row.access === 'invited' && userId) {
      const u = await this.svc.users.get(userId);
      allowedByAccess = !!u?.email && u.email_verified && row.invited_emails.includes(u.email);
    }
    const needsLogin = !allowedByAccess && !userId;
    let passwordOk = !row.password_hash || member;
    if (!passwordOk && shareToken) {
      const t = await verifyPurposeToken<{ sid: string; pv: number }>(this.ctx.config, 'share', shareToken);
      passwordOk = !!t && t.sid === row.id && t.pv === row.password_version;
    }
    return { member, needsLogin, needsPassword: !passwordOk, allowed: allowedByAccess && passwordOk };
  }

  async info(slug: string, userId: string | null): Promise<PublicShareInfo> {
    const row = await this.bySlug(slug);
    const ev = await this.evaluate(row, userId, undefined);
    const projectName = (await this.ctx.db.one<{ name: string }>('SELECT name FROM projects WHERE id = $1', [row.project_id]))?.name ?? row.name;
    const plan = (await this.svc.entitlements.get(row.workspace_id)).plan;
    return {
      slug: row.slug,
      name: row.name,
      projectName,
      needsPassword: !!row.password_hash && !ev.member,
      needsLogin: ev.needsLogin,
      expired: this.expired(row),
      allowComments: row.allow_comments,
      allowDownload: row.allow_download,
      showNotes: row.show_notes,
      showSitemap: row.show_sitemap,
      watermark: !planHas(plan, 'noWatermark'),
    };
  }

  async unlock(slug: string, password: string): Promise<{ shareToken: string }> {
    const row = await this.bySlug(slug);
    if (this.expired(row)) throw new HttpError(410, 'share_expired', 'This link has expired.');
    if (!row.password_hash) throw badRequest('This prototype is not password protected.', 'no_password');
    if (typeof password !== 'string' || !(await verifyPassword(password, row.password_hash))) throw forbidden('Incorrect password.', 'invalid_password');
    return { shareToken: await signPurposeToken(this.ctx.config, 'share', { sid: row.id, pv: row.password_version }, SHARE_TOKEN_TTL) };
  }

  /** Throws unless the viewer may open the share. */
  async authorize(slug: string, userId: string | null, shareToken: string | undefined): Promise<ShareViewer> {
    const row = await this.bySlug(slug);
    if (this.expired(row)) throw new HttpError(410, 'share_expired', 'This link has expired.');
    const ev = await this.evaluate(row, userId, shareToken);
    if (ev.needsLogin) throw unauthorized('Sign in to view this prototype.', 'login_required');
    if (!ev.allowed && !ev.needsPassword) throw forbidden('You do not have access to this prototype.', 'no_access');
    if (ev.needsPassword) throw new HttpError(401, 'password_required', 'This prototype is password protected.');
    return { share: row, userId, member: ev.member };
  }

  async prototype(slug: string, userId: string | null, shareToken: string | undefined): Promise<PublishedPrototype> {
    const viewer = await this.authorize(slug, userId, shareToken);
    const row = viewer.share;
    const snap = (await this.ctx.db.one<{ snapshot: Project }>('UPDATE shares SET views = views + 1 WHERE id = $1 RETURNING snapshot', [row.id]))!;
    const project = row.show_notes ? snap.snapshot : stripNotes(snap.snapshot);
    return { info: await this.info(slug, userId), project, startPageId: row.start_page_id };
  }
}

function stripNotes(p: Project): Project {
  const pages = Object.fromEntries(
    Object.entries(p.pages).map(([id, page]) => [id, { ...page, notes: {}, widgets: Object.fromEntries(Object.entries(page.widgets ?? {}).map(([wid, w]) => [wid, { ...w, notes: {} }])) }]),
  );
  const masters = Object.fromEntries(
    Object.entries(p.masters ?? {}).map(([id, m]) => [id, { ...m, notes: {}, widgets: Object.fromEntries(Object.entries(m.widgets ?? {}).map(([wid, w]) => [wid, { ...w, notes: {} }])) }]),
  );
  return { ...p, pages, masters } as Project;
}
