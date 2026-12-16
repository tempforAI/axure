import type { AuditLogEntry, Page } from '@prototyle/api';
import type { Ctx, ReqMeta } from '../context';
import type { Queryable } from '../db/db';
import { newId } from '../lib/crypto';
import { isoNN } from '../lib/time';

export interface AuditInput {
  workspaceId: string | null;
  actorId: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
  meta?: ReqMeta | null;
}

interface AuditRow {
  seq: number;
  id: string;
  workspace_id: string | null;
  actor_id: string | null;
  actor_name: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  created_at: Date;
}

/** Security-relevant actions: sign-ins, member and role changes, deletions, shares, billing, SSO. */
export class AuditService {
  constructor(private ctx: Ctx) {}

  async log(input: AuditInput, q: Queryable = this.ctx.db): Promise<void> {
    try {
      await q.exec(
        `INSERT INTO audit_logs (id, workspace_id, actor_id, actor_name, action, target_type, target_id, metadata, ip)
         VALUES ($1, $2, $3, (SELECT name FROM users WHERE id = $3), $4, $5, $6, $7, $8)`,
        [newId(), input.workspaceId, input.actorId, input.action, input.targetType ?? null, input.targetId ?? null, JSON.stringify(input.metadata ?? {}), input.meta?.ip ?? null],
      );
    } catch (err) {
      this.ctx.log.error({ err, action: input.action }, 'failed to write audit log');
    }
  }

  /** Log the same action in every workspace the user belongs to (used for sign-ins). */
  async logForUser(userId: string, action: string, metadata: Record<string, unknown>, meta: ReqMeta | null): Promise<void> {
    await this.ctx.db.exec(
      `INSERT INTO audit_logs (id, workspace_id, actor_id, actor_name, action, target_type, target_id, metadata, ip)
       SELECT substr(md5(random()::text || m.workspace_id), 1, 16), m.workspace_id, $1, u.name, $2, 'user', $1, $3, $4
       FROM workspace_members m JOIN users u ON u.id = m.user_id WHERE m.user_id = $1`,
      [userId, action, JSON.stringify(metadata), meta?.ip ?? null],
    );
  }

  async list(workspaceId: string, opts: { cursor?: string; action?: string; actorId?: string; limit?: number }): Promise<Page<AuditLogEntry>> {
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
    const cursor = opts.cursor ? Number.parseInt(opts.cursor, 10) : null;
    const rows = await this.ctx.db.query<AuditRow>(
      `SELECT * FROM audit_logs WHERE workspace_id = $1
         AND ($2::bigint IS NULL OR seq < $2) AND ($3::text IS NULL OR action = $3 OR action LIKE $3 || '.%') AND ($4::text IS NULL OR actor_id = $4)
       ORDER BY seq DESC LIMIT $5`,
      [workspaceId, Number.isFinite(cursor) ? cursor : null, opts.action ?? null, opts.actorId ?? null, limit + 1],
    );
    const more = rows.length > limit;
    const items = rows.slice(0, limit).map(toEntry);
    return { items, nextCursor: more ? String(rows[limit - 1]!.seq) : null };
  }

  async exportCsv(workspaceId: string): Promise<string> {
    const rows = await this.ctx.db.query<AuditRow>(`SELECT * FROM audit_logs WHERE workspace_id = $1 ORDER BY seq DESC LIMIT 100000`, [workspaceId]);
    const header = ['id', 'createdAt', 'actorId', 'actorName', 'action', 'targetType', 'targetId', 'ip', 'metadata'];
    const lines = rows.map((r) => [r.id, isoNN(r.created_at), r.actor_id, r.actor_name, r.action, r.target_type, r.target_id, r.ip, JSON.stringify(r.metadata)].map(csvCell).join(','));
    return `﻿${[header.join(','), ...lines].join('\r\n')}\r\n`;
  }
}

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s = String(v);
  // Neutralise spreadsheet formula injection.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toEntry(r: AuditRow): AuditLogEntry {
  return {
    id: r.id,
    workspaceId: r.workspace_id!,
    actorId: r.actor_id,
    actorName: r.actor_name,
    action: r.action,
    targetType: r.target_type,
    targetId: r.target_id,
    metadata: r.metadata ?? {},
    ip: r.ip,
    createdAt: isoNN(r.created_at),
  };
}
