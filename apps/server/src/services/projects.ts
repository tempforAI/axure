import { applyProjectPatches, migrateProject, type Patch, type Project } from '@prototyle/core';
import { PLANS, roleAtLeast, withinLimit, type Member, type Page, type ProjectDocument, type ProjectSummary, type ProjectVersion, type Role, type SaveProjectRequest, type SaveProjectResponse, type WirePatch } from '@prototyle/api';
import type { Ctx, ReqMeta } from '../context';
import type { Queryable, Tx } from '../db/db';
import { newId } from '../lib/crypto';
import { badRequest, conflict, forbidden, HttpError, notFound, planLimit } from '../lib/errors';
import { KeyedMutex } from '../lib/lock';
import { isoNN, MINUTE } from '../lib/time';
import type { Services } from './index';

export interface ProjectRow {
  id: string;
  workspace_id: string;
  name: string;
  description: string;
  owner_id: string | null;
  revision: number;
  thumbnail: string | null;
  size: number;
  created_at: Date;
  updated_at: Date;
  updated_by: string | null;
  last_auto_version_at: Date | null;
}

const META_COLS = 'p.id, p.workspace_id, p.name, p.description, p.owner_id, p.revision, p.thumbnail, p.size, p.created_at, p.updated_at, p.updated_by, p.last_auto_version_at';
export const AUTO_VERSION_INTERVAL = 10 * MINUTE;
/** Patches older than this many revisions are not replayed; the client gets a snapshot. */
const MAX_CATCHUP = 500;
/** A realtime patch may be based on a revision at most this far behind. */
const MAX_PATCH_DRIFT = 200;
const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

export class ProjectService {
  private locks = new KeyedMutex();

  constructor(
    private ctx: Ctx,
    private svc: Services,
  ) {}

  // ------------------------------------------------------------ access

  async access(projectId: string, userId: string, min: Role, q: Queryable = this.ctx.db): Promise<{ row: ProjectRow; role: Role }> {
    const r = await q.one<ProjectRow & { role: Role | null }>(
      `SELECT ${META_COLS}, m.role FROM projects p LEFT JOIN workspace_members m ON m.workspace_id = p.workspace_id AND m.user_id = $2 WHERE p.id = $1`,
      [projectId, userId],
    );
    if (!r || !r.role) throw notFound('Project');
    if (!roleAtLeast(r.role, min)) throw forbidden(`This needs the ${min} role or higher.`);
    const { role, ...row } = r;
    return { row, role };
  }

  toSummary(row: ProjectRow, role: Role): ProjectSummary {
    return {
      id: row.id,
      workspaceId: row.workspace_id,
      name: row.name,
      description: row.description,
      thumbnail: row.thumbnail,
      ownerId: row.owner_id ?? '',
      revision: row.revision,
      createdAt: isoNN(row.created_at),
      updatedAt: isoNN(row.updated_at),
      updatedBy: row.updated_by,
      role,
    };
  }

  /** Validate and normalise a document coming from a client. */
  normalize(input: unknown, id: string): { project: Project; size: number } {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw badRequest('project must be an object.', 'invalid_project');
    const p = input as Partial<Project>;
    if (!p.pages || typeof p.pages !== 'object' || Array.isArray(p.pages)) throw badRequest('project.pages is required.', 'invalid_project');
    const project = migrateProject({ ...(p as Project), id, name: typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 200) : 'Untitled' });
    const size = Buffer.byteLength(JSON.stringify(project));
    if (size > this.ctx.config.maxProjectBytes) throw new HttpError(413, 'project_too_large', `Projects are limited to ${Math.round(this.ctx.config.maxProjectBytes / 1048576)} MB.`);
    return { project, size };
  }

  private async assertStorage(workspaceId: string, addBytes: number, q: Queryable, excludeProjectId?: string): Promise<void> {
    const ent = await this.svc.entitlements.get(workspaceId, q);
    const limitMb = PLANS[ent.plan].limits.storageMb;
    if (limitMb < 0) return;
    const r = await q.one<{ used: number }>(`SELECT COALESCE(sum(size), 0)::bigint AS used FROM projects WHERE workspace_id = $1 AND id <> COALESCE($2, '')`, [workspaceId, excludeProjectId ?? null]);
    if (Number(r?.used ?? 0) + addBytes > limitMb * 1048576) throw planLimit(`This workspace has reached its ${limitMb} MB storage limit.`, { limit: 'storageMb', value: limitMb });
  }

  private async assertProjectCount(workspaceId: string, q: Queryable): Promise<void> {
    const ent = await this.svc.entitlements.get(workspaceId, q);
    const limit = PLANS[ent.plan].limits.cloudProjects;
    const r = await q.one<{ n: number }>('SELECT count(*)::int AS n FROM projects WHERE workspace_id = $1', [workspaceId]);
    if (!withinLimit(limit, Number(r?.n ?? 0))) throw planLimit(`The ${PLANS[ent.plan].name} plan includes ${limit} cloud projects. Upgrade for unlimited projects.`, { limit: 'cloudProjects', value: limit });
  }

  // ------------------------------------------------------------ CRUD

  async list(workspaceId: string, userId: string, opts: { q?: string; cursor?: string; limit?: number }): Promise<Page<ProjectSummary>> {
    const { role } = await this.svc.workspaces.requireRole(workspaceId, userId, 'viewer');
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
    let cAt: string | null = null;
    let cId: string | null = null;
    if (opts.cursor) {
      try {
        const [at, id] = Buffer.from(opts.cursor, 'base64url').toString('utf8').split('|');
        if (at && id && !Number.isNaN(Date.parse(at))) [cAt, cId] = [at, id];
      } catch {
        /* invalid cursor = first page */
      }
    }
    const q = opts.q?.trim() ? `%${opts.q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
    const rows = await this.ctx.db.query<ProjectRow>(
      `SELECT ${META_COLS} FROM projects p WHERE p.workspace_id = $1
         AND ($2::text IS NULL OR p.name ILIKE $2 OR p.description ILIKE $2)
         AND ($3::timestamptz IS NULL OR (p.updated_at, p.id) < ($3::timestamptz, $4::text))
       ORDER BY p.updated_at DESC, p.id DESC LIMIT $5`,
      [workspaceId, q, cAt, cId, limit + 1],
    );
    const items = rows.slice(0, limit).map((r) => this.toSummary(r, role));
    const last = rows.length > limit ? rows[limit - 1]! : null;
    return { items, nextCursor: last ? Buffer.from(`${last.updated_at.toISOString()}|${last.id}`).toString('base64url') : null };
  }

  async create(workspaceId: string, userId: string, input: unknown): Promise<ProjectDocument> {
    const { role } = await this.svc.workspaces.requireRole(workspaceId, userId, 'editor');
    const id = newId();
    const { project, size } = this.normalize(input, id);
    const row = await this.ctx.db.tx(async (tx) => {
      await tx.exec('SELECT pg_advisory_xact_lock(hashtext($1))', [`projects:${workspaceId}`]);
      await this.assertProjectCount(workspaceId, tx);
      await this.assertStorage(workspaceId, size, tx);
      return (await tx.one<ProjectRow>(
        `INSERT INTO projects (id, workspace_id, name, description, owner_id, document, revision, size, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $5) RETURNING ${META_COLS.replace(/p\./g, '')}`,
        [id, workspaceId, project.name, project.description ?? '', userId, JSON.stringify(project), size],
      ))!;
    });
    return { summary: this.toSummary(row, role), project };
  }

  async get(projectId: string, userId: string): Promise<ProjectDocument> {
    const { row, role } = await this.access(projectId, userId, 'viewer');
    const doc = await this.ctx.db.one<{ document: Project }>('SELECT document FROM projects WHERE id = $1', [projectId]);
    return { summary: this.toSummary(row, role), project: doc!.document };
  }

  async save(projectId: string, userId: string, req: SaveProjectRequest): Promise<SaveProjectResponse> {
    const { row } = await this.access(projectId, userId, 'editor');
    const { project, size } = this.normalize(req.project, projectId);
    const result = await this.locks.run(projectId, () =>
      this.ctx.db.tx(async (tx) => {
        const cur = await tx.one<{ revision: number; workspace_id: string }>('SELECT revision, workspace_id FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
        if (!cur) throw notFound('Project');
        if (cur.revision !== req.baseRevision)
          throw conflict('The project was changed by someone else. Reload to get the latest version.', 'revision_conflict', { revision: cur.revision, baseRevision: req.baseRevision });
        await this.assertStorage(cur.workspace_id, size, tx, projectId);
        return this.writeDocument(tx, projectId, userId, project, size, { thumbnail: req.thumbnail, clientId: null });
      }),
    );
    await this.afterWrite(row.workspace_id, projectId, userId, project, result);
    return { revision: result.revision, updatedAt: result.updatedAt };
  }

  /** Store a full document, bump the revision, log a snapshot marker and take an auto version when due. */
  private async writeDocument(
    tx: Tx,
    projectId: string,
    userId: string,
    project: Project,
    size: number,
    opts: { thumbnail?: string | null; clientId: string | null; patches?: WirePatch[] },
  ): Promise<{ revision: number; updatedAt: string; autoVersion: boolean }> {
    const r = (await tx.one<{ revision: number; updated_at: Date; last_auto_version_at: Date | null }>(
      `UPDATE projects SET document = $2, revision = revision + 1, size = $3, name = $4, description = $5, updated_at = now(), updated_by = $6,
         thumbnail = CASE WHEN $8 THEN $7 ELSE thumbnail END
       WHERE id = $1 RETURNING revision, updated_at, last_auto_version_at`,
      [projectId, JSON.stringify(project), size, project.name, project.description ?? '', userId, opts.thumbnail ?? null, opts.thumbnail !== undefined],
    ))!;
    await tx.exec(`INSERT INTO project_ops (project_id, revision, patches, user_id, client_id) VALUES ($1, $2, $3, $4, $5)`, [
      projectId,
      r.revision,
      opts.patches ? JSON.stringify(opts.patches) : null,
      userId,
      opts.clientId,
    ]);
    const now = this.ctx.now();
    const due = !r.last_auto_version_at || now.getTime() - r.last_auto_version_at.getTime() >= AUTO_VERSION_INTERVAL;
    if (due) {
      await tx.exec(`INSERT INTO project_versions (id, project_id, revision, label, auto, document, author_id, size) VALUES ($1, $2, $3, '', true, $4, $5, $6)`, [
        newId(),
        projectId,
        r.revision,
        JSON.stringify(project),
        userId,
        size,
      ]);
      await tx.exec('UPDATE projects SET last_auto_version_at = $2 WHERE id = $1', [projectId, now]);
    }
    return { revision: r.revision, updatedAt: isoNN(r.updated_at), autoVersion: due };
  }

  /** Tell live editors about a full-document change and notify watchers (at most once per auto-version interval). */
  private async afterWrite(workspaceId: string, projectId: string, userId: string, project: Project, result: { revision: number; autoVersion: boolean }): Promise<void> {
    await this.svc.hub.publishProject(projectId, {
      type: 'patch',
      projectId,
      revision: result.revision,
      patches: [{ op: 'replace', path: [], value: project }],
      fromClientId: 'server',
      userId,
    });
    if (result.autoVersion) {
      const user = await this.svc.users.get(userId);
      void this.svc.notifications.emit({
        event: 'project.updated',
        workspaceId,
        projectId,
        actorId: userId,
        title: `${user?.name ?? 'Someone'} updated ${project.name}`,
        body: `Revision ${result.revision}`,
        link: `${this.ctx.config.publicAppUrl}/#/projects/${projectId}`,
      });
    }
  }

  async updateMeta(projectId: string, userId: string, patch: { name?: string; description?: string; workspaceId?: string }, meta: ReqMeta): Promise<ProjectSummary> {
    const { row, role } = await this.access(projectId, userId, 'editor');
    if (patch.workspaceId && patch.workspaceId !== row.workspace_id) {
      if (!roleAtLeast(role, 'admin') && row.owner_id !== userId) throw forbidden('Only admins or the project owner can move a project.');
      await this.svc.workspaces.requireRole(patch.workspaceId, userId, 'editor');
      await this.ctx.db.tx(async (tx) => {
        await tx.exec('SELECT pg_advisory_xact_lock(hashtext($1))', [`projects:${patch.workspaceId}`]);
        await this.assertProjectCount(patch.workspaceId!, tx);
        await this.assertStorage(patch.workspaceId!, row.size, tx);
        await tx.exec('UPDATE projects SET workspace_id = $2 WHERE id = $1', [projectId, patch.workspaceId]);
        await tx.exec('UPDATE shares SET workspace_id = $2 WHERE project_id = $1', [projectId, patch.workspaceId]);
      });
      await this.svc.audit.log({ workspaceId: row.workspace_id, actorId: userId, action: 'project.move', targetType: 'project', targetId: projectId, metadata: { to: patch.workspaceId }, meta });
    }
    if (patch.name !== undefined || patch.description !== undefined) {
      const name = patch.name?.trim().slice(0, 200);
      if (patch.name !== undefined && !name) throw badRequest('Project name is required.');
      await this.locks.run(projectId, () =>
        this.ctx.db.tx(async (tx) => {
          const cur = (await tx.one<{ document: Project }>('SELECT document FROM projects WHERE id = $1 FOR UPDATE', [projectId]))!;
          const next: Project = { ...cur.document, name: name ?? cur.document.name, description: patch.description ?? cur.document.description };
          const res = await this.writeDocument(tx, projectId, userId, next, Buffer.byteLength(JSON.stringify(next)), { clientId: null });
          await this.svc.hub.publishProject(projectId, { type: 'patch', projectId, revision: res.revision, patches: [{ op: 'replace', path: [], value: next }], fromClientId: 'server', userId });
        }),
      );
    }
    const { row: updated, role: newRole } = await this.access(projectId, userId, 'viewer');
    return this.toSummary(updated, newRole);
  }

  async remove(projectId: string, userId: string, meta: ReqMeta): Promise<void> {
    const { row, role } = await this.access(projectId, userId, 'editor');
    if (!roleAtLeast(role, 'admin') && row.owner_id !== userId) throw forbidden('Only admins or the project owner can delete a project.');
    await this.ctx.db.exec('DELETE FROM projects WHERE id = $1', [projectId]);
    await this.svc.audit.log({ workspaceId: row.workspace_id, actorId: userId, action: 'project.delete', targetType: 'project', targetId: projectId, metadata: { name: row.name }, meta });
  }

  async duplicate(projectId: string, userId: string): Promise<ProjectSummary> {
    const { row } = await this.access(projectId, userId, 'viewer');
    const { role } = await this.svc.workspaces.requireRole(row.workspace_id, userId, 'editor');
    const src = (await this.ctx.db.one<{ document: Project }>('SELECT document FROM projects WHERE id = $1', [projectId]))!;
    const id = newId();
    const now = this.ctx.now().toISOString();
    const project: Project = { ...src.document, id, name: `${src.document.name} (copy)`.slice(0, 200), createdAt: now, updatedAt: now };
    const size = Buffer.byteLength(JSON.stringify(project));
    const created = await this.ctx.db.tx(async (tx) => {
      await tx.exec('SELECT pg_advisory_xact_lock(hashtext($1))', [`projects:${row.workspace_id}`]);
      await this.assertProjectCount(row.workspace_id, tx);
      await this.assertStorage(row.workspace_id, size, tx);
      return (await tx.one<ProjectRow>(
        `INSERT INTO projects (id, workspace_id, name, description, owner_id, document, revision, size, thumbnail, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8, $5) RETURNING ${META_COLS.replace(/p\./g, '')}`,
        [id, row.workspace_id, project.name, project.description ?? '', userId, JSON.stringify(project), size, row.thumbnail],
      ))!;
    });
    return this.toSummary(created, role);
  }

  // ------------------------------------------------------------ versions

  async versions(projectId: string, userId: string): Promise<ProjectVersion[]> {
    await this.access(projectId, userId, 'viewer');
    const rows = await this.ctx.db.query<VersionRow>(
      `SELECT v.id, v.project_id, v.revision, v.label, v.auto, v.created_at, v.author_id, u.name AS author_name, v.size
       FROM project_versions v LEFT JOIN users u ON u.id = v.author_id WHERE v.project_id = $1 ORDER BY v.created_at DESC LIMIT 500`,
      [projectId],
    );
    return rows.map(toVersion);
  }

  async createVersion(projectId: string, userId: string, label: string): Promise<ProjectVersion> {
    await this.access(projectId, userId, 'editor');
    const clean = label.trim().slice(0, 200);
    if (!clean) throw badRequest('Version label is required.');
    const id = newId();
    await this.ctx.db.exec(
      `INSERT INTO project_versions (id, project_id, revision, label, auto, document, author_id, size)
       SELECT $1, id, revision, $2, false, document, $3, size FROM projects WHERE id = $4`,
      [id, clean, userId, projectId],
    );
    return (await this.version(projectId, userId, id)).version;
  }

  async version(projectId: string, userId: string, versionId: string): Promise<{ version: ProjectVersion; project: Project }> {
    await this.access(projectId, userId, 'viewer');
    const r = await this.ctx.db.one<VersionRow & { document: Project }>(
      `SELECT v.id, v.project_id, v.revision, v.label, v.auto, v.created_at, v.author_id, u.name AS author_name, v.size, v.document
       FROM project_versions v LEFT JOIN users u ON u.id = v.author_id WHERE v.project_id = $1 AND v.id = $2`,
      [projectId, versionId],
    );
    if (!r) throw notFound('Version');
    return { version: toVersion(r), project: r.document };
  }

  async restore(projectId: string, userId: string, versionId: string): Promise<SaveProjectResponse> {
    const { row } = await this.access(projectId, userId, 'editor');
    const v = await this.ctx.db.one<{ document: Project; revision: number; label: string; created_at: Date }>('SELECT document, revision, label, created_at FROM project_versions WHERE id = $1 AND project_id = $2', [
      versionId,
      projectId,
    ]);
    if (!v) throw notFound('Version');
    const project: Project = { ...v.document, id: projectId };
    const size = Buffer.byteLength(JSON.stringify(project));
    const result = await this.locks.run(projectId, () =>
      this.ctx.db.tx(async (tx) => {
        // Keep the state being replaced so the restore can be undone.
        await tx.exec(
          `INSERT INTO project_versions (id, project_id, revision, label, auto, document, author_id, size)
           SELECT $1, id, revision, $2, false, document, $3, size FROM projects WHERE id = $4`,
          [newId(), `Before restoring ${v.label || `revision ${v.revision}`}`.slice(0, 200), userId, projectId],
        );
        return this.writeDocument(tx, projectId, userId, project, size, { clientId: null });
      }),
    );
    await this.afterWrite(row.workspace_id, projectId, userId, project, result);
    return { revision: result.revision, updatedAt: result.updatedAt };
  }

  async mentionable(projectId: string, userId: string, q: string): Promise<Array<Pick<Member, 'userId' | 'name' | 'email' | 'avatarUrl'>>> {
    const { row } = await this.access(projectId, userId, 'viewer');
    const like = `%${(q ?? '').trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = await this.ctx.db.query<{ user_id: string; name: string; email: string | null; avatar_url: string | null }>(
      `SELECT u.id AS user_id, u.name, u.email, u.avatar_url FROM workspace_members m JOIN users u ON u.id = m.user_id
       WHERE m.workspace_id = $1 AND (u.name ILIKE $2 OR u.email ILIKE $2) ORDER BY u.name LIMIT 20`,
      [row.workspace_id, like],
    );
    return rows.map((r) => ({ userId: r.user_id, name: r.name, email: r.email, avatarUrl: r.avatar_url }));
  }

  // ------------------------------------------------------------ realtime

  /** Patches the client missed since `since`, or a full snapshot when the log cannot bridge the gap. */
  async catchUp(projectId: string, since: number): Promise<{ revision: number; catchUp: { patches: WirePatch[] } | { project: Project } }> {
    const cur = (await this.ctx.db.one<{ revision: number }>('SELECT revision FROM projects WHERE id = $1', [projectId]))!;
    const snapshot = async () => {
      const r = (await this.ctx.db.one<{ document: Project; revision: number }>('SELECT document, revision FROM projects WHERE id = $1', [projectId]))!;
      return { revision: r.revision, catchUp: { project: r.document } };
    };
    if (!Number.isInteger(since) || since > cur.revision || cur.revision - since > MAX_CATCHUP) return snapshot();
    if (since === cur.revision) return { revision: cur.revision, catchUp: { patches: [] } };
    const ops = await this.ctx.db.query<{ revision: number; patches: WirePatch[] | null }>(
      'SELECT revision, patches FROM project_ops WHERE project_id = $1 AND revision > $2 AND revision <= $3 ORDER BY revision',
      [projectId, since, cur.revision],
    );
    if (ops.length !== cur.revision - since || ops.some((o) => !o.patches)) return snapshot();
    return { revision: cur.revision, catchUp: { patches: ops.flatMap((o) => o.patches!) } };
  }

  /** Apply realtime patches (serialised per project). Throws HttpError with a reason on rejection. */
  async applyPatches(projectId: string, userId: string, clientId: string, baseRevision: number, patches: WirePatch[]): Promise<{ revision: number; workspaceId: string }> {
    validatePatches(patches);
    return this.locks.run(projectId, () =>
      this.ctx.db.tx(async (tx) => {
        const cur = await tx.one<{ document: Project; revision: number; workspace_id: string }>('SELECT document, revision, workspace_id FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
        if (!cur) throw notFound('Project');
        if (!Number.isInteger(baseRevision) || baseRevision > cur.revision) throw badRequest('Unknown base revision.', 'invalid_revision');
        if (cur.revision - baseRevision > MAX_PATCH_DRIFT) throw conflict('Too far behind; reload the project.', 'stale');
        let next: Project;
        try {
          next = applyProjectPatches(cur.document, patches as Patch[]);
        } catch (err) {
          throw conflict(`Patch does not apply: ${(err as Error).message}`, 'apply_failed');
        }
        if (!next || typeof next !== 'object' || typeof next.pages !== 'object') throw badRequest('Patch produced an invalid project.', 'invalid_project');
        next = { ...next, id: projectId };
        const size = Buffer.byteLength(JSON.stringify(next));
        if (size > this.ctx.config.maxProjectBytes) throw new HttpError(413, 'project_too_large', 'Project size limit reached.');
        const res = await this.writeDocument(tx, projectId, userId, next, size, { clientId, patches });
        return { revision: res.revision, workspaceId: cur.workspace_id };
      }),
    );
  }

  /** Remove auto versions past the plan's retention and old patch log entries. */
  async pruneHistory(): Promise<{ versions: number; ops: number }> {
    let versions = 0;
    for (const [plan, p] of Object.entries(PLANS)) {
      const days = p.limits.versionHistoryDays;
      if (days < 0 || this.ctx.config.selfHosted) continue;
      versions += await this.ctx.db.exec(
        `DELETE FROM project_versions v USING projects p LEFT JOIN subscriptions s ON s.workspace_id = p.workspace_id
         WHERE v.project_id = p.id AND v.auto AND v.created_at < now() - make_interval(days => $2)
           AND (CASE WHEN s.plan IS NULL OR s.status NOT IN ('active','trialing','past_due') OR (s.current_period_end IS NOT NULL AND s.current_period_end < now() - interval '14 days') THEN 'free' ELSE s.plan END) = $1`,
        [plan, days],
      );
    }
    const ops = await this.ctx.db.exec(`DELETE FROM project_ops o USING projects p WHERE o.project_id = p.id AND (o.revision < p.revision - $1 OR o.created_at < now() - interval '30 days')`, [MAX_CATCHUP]);
    return { versions, ops };
  }
}

export function validatePatches(patches: unknown): asserts patches is WirePatch[] {
  if (!Array.isArray(patches) || patches.length === 0) throw badRequest('patches must be a non-empty array.', 'invalid_patch');
  if (patches.length > 5000) throw badRequest('Too many patches in one message.', 'invalid_patch');
  for (const p of patches as WirePatch[]) {
    if (!p || typeof p !== 'object' || !['add', 'remove', 'replace'].includes(p.op) || !Array.isArray(p.path)) throw badRequest('Malformed patch.', 'invalid_patch');
    if (p.path.length === 0 && p.op !== 'replace') throw badRequest('Malformed patch.', 'invalid_patch');
    for (const seg of p.path) {
      if (typeof seg !== 'string' && typeof seg !== 'number') throw badRequest('Malformed patch path.', 'invalid_patch');
      if (typeof seg === 'string' && FORBIDDEN_KEYS.has(seg)) throw badRequest('Forbidden patch path.', 'invalid_patch');
    }
  }
}

interface VersionRow {
  id: string;
  project_id: string;
  revision: number;
  label: string;
  auto: boolean;
  created_at: Date;
  author_id: string | null;
  author_name: string | null;
  size: number;
}

function toVersion(r: VersionRow): ProjectVersion {
  return { id: r.id, projectId: r.project_id, revision: r.revision, label: r.label, auto: r.auto, createdAt: isoNN(r.created_at), authorId: r.author_id, authorName: r.author_name, size: r.size };
}
