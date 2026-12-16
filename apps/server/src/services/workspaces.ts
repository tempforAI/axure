import { roleAtLeast, type Invitation, type Member, type Role, type Workspace } from '@prototyle/api';
import type { Ctx, ReqMeta } from '../context';
import type { Queryable } from '../db/db';
import { newId, newSlug, randomToken, sha256 } from '../lib/crypto';
import { badRequest, conflict, forbidden, HttpError, notFound, planLimit } from '../lib/errors';
import { mailLayout } from '../lib/mailer';
import { addDays, isoNN } from '../lib/time';
import type { Services } from './index';
import { normalizeEmail } from './users';

export interface WorkspaceRow {
  id: string;
  name: string;
  slug: string;
  kind: 'personal' | 'team';
  owner_id: string | null;
  avatar_url: string | null;
  created_at: Date;
}

const SEAT_ROLES: Role[] = ['owner', 'admin', 'editor'];
export const usesSeat = (role: Role) => SEAT_ROLES.includes(role);

export class WorkspaceService {
  constructor(
    private ctx: Ctx,
    private svc: Services,
  ) {}

  async row(id: string, q: Queryable = this.ctx.db): Promise<WorkspaceRow | null> {
    return q.one<WorkspaceRow>('SELECT * FROM workspaces WHERE id = $1', [id]);
  }

  async role(workspaceId: string, userId: string, q: Queryable = this.ctx.db): Promise<Role | null> {
    const r = await q.one<{ role: Role }>('SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2', [workspaceId, userId]);
    return r?.role ?? null;
  }

  /** The caller's role, or 404 when they are not a member (existence is not revealed). */
  async requireRole(workspaceId: string, userId: string, min: Role, q: Queryable = this.ctx.db): Promise<{ ws: WorkspaceRow; role: Role }> {
    const r = await q.one<WorkspaceRow & { role: Role }>(
      `SELECT w.*, m.role FROM workspaces w JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = $2 WHERE w.id = $1`,
      [workspaceId, userId],
    );
    if (!r) throw notFound('Workspace');
    if (!roleAtLeast(r.role, min)) throw forbidden(`This needs the ${min} role or higher in the workspace.`);
    const { role, ...ws } = r;
    return { ws, role };
  }

  async seatsUsed(workspaceId: string, q: Queryable = this.ctx.db): Promise<number> {
    const r = await q.one<{ n: number }>(
      `SELECT (SELECT count(*) FROM workspace_members WHERE workspace_id = $1 AND role = ANY($2))
            + (SELECT count(*) FROM invitations WHERE workspace_id = $1 AND role = ANY($2) AND accepted_at IS NULL AND expires_at > now()) AS n`,
      [workspaceId, SEAT_ROLES],
    );
    return Number(r?.n ?? 0);
  }

  async assertSeatAvailable(workspaceId: string, extra = 1, q: Queryable = this.ctx.db): Promise<void> {
    const ent = await this.svc.entitlements.get(workspaceId, q);
    const used = await this.seatsUsed(workspaceId, q);
    if (used + extra > ent.seats) throw planLimit(`All ${ent.seats} editor seats are in use. Add seats or invite as viewer or commenter.`, { limit: 'seats', seats: ent.seats, used });
  }

  async toWorkspace(row: WorkspaceRow, role: Role, q: Queryable = this.ctx.db): Promise<Workspace> {
    const ent = await this.svc.entitlements.get(row.id, q);
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      kind: row.kind,
      plan: ent.plan,
      role,
      seats: ent.seats,
      seatsUsed: await this.seatsUsed(row.id, q),
      createdAt: isoNN(row.created_at),
      avatarUrl: row.avatar_url,
    };
  }

  async list(userId: string): Promise<Workspace[]> {
    const rows = await this.ctx.db.query<WorkspaceRow & { role: Role }>(
      `SELECT w.*, m.role FROM workspaces w JOIN workspace_members m ON m.workspace_id = w.id WHERE m.user_id = $1
       ORDER BY (w.kind = 'personal') DESC, w.created_at`,
      [userId],
    );
    return Promise.all(rows.map((r) => this.toWorkspace(r, r.role)));
  }

  async get(id: string, userId: string): Promise<Workspace> {
    const { ws, role } = await this.requireRole(id, userId, 'viewer');
    return this.toWorkspace(ws, role);
  }

  async create(userId: string, name: string, meta: ReqMeta): Promise<Workspace> {
    const clean = name.trim().slice(0, 100);
    if (!clean) throw badRequest('Workspace name is required.');
    const id = newId();
    const row = await this.ctx.db.tx(async (tx) => {
      const ws = (await tx.one<WorkspaceRow>(`INSERT INTO workspaces (id, name, slug, kind, owner_id) VALUES ($1, $2, $3, 'team', $4) RETURNING *`, [id, clean, await this.uniqueSlug(clean, tx), userId]))!;
      await tx.exec(`INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')`, [id, userId]);
      await tx.exec(`INSERT INTO subscriptions (workspace_id) VALUES ($1)`, [id]);
      return ws;
    });
    await this.svc.audit.log({ workspaceId: id, actorId: userId, action: 'workspace.create', targetType: 'workspace', targetId: id, meta });
    return this.toWorkspace(row, 'owner');
  }

  private async uniqueSlug(name: string, q: Queryable): Promise<string> {
    const base =
      name
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'team';
    for (let i = 0; i < 5; i++) {
      const slug = i === 0 ? base : `${base}-${newSlug(4)}`;
      if (!(await q.one('SELECT 1 FROM workspaces WHERE slug = $1', [slug]))) return slug;
    }
    return `${base}-${newSlug(8)}`;
  }

  async update(id: string, userId: string, patch: { name?: string; slug?: string; avatarUrl?: string | null }, meta: ReqMeta): Promise<Workspace> {
    const { role } = await this.requireRole(id, userId, 'admin');
    if (patch.slug !== undefined) {
      if (!/^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/.test(patch.slug)) throw badRequest('Slug must be 3-48 lower-case letters, digits or dashes.', 'invalid_slug');
      const taken = await this.ctx.db.one('SELECT 1 FROM workspaces WHERE slug = $1 AND id <> $2', [patch.slug, id]);
      if (taken) throw conflict('This slug is already taken.', 'slug_taken');
    }
    const row = (await this.ctx.db.one<WorkspaceRow>(
      `UPDATE workspaces SET name = COALESCE($2, name), slug = COALESCE($3, slug), avatar_url = CASE WHEN $5 THEN $4 ELSE avatar_url END, updated_at = now() WHERE id = $1 RETURNING *`,
      [id, patch.name?.trim().slice(0, 100) || null, patch.slug ?? null, patch.avatarUrl ?? null, patch.avatarUrl !== undefined],
    ))!;
    await this.svc.audit.log({ workspaceId: id, actorId: userId, action: 'workspace.update', targetType: 'workspace', targetId: id, metadata: patch, meta });
    return this.toWorkspace(row, role);
  }

  async remove(id: string, userId: string, meta: ReqMeta): Promise<void> {
    const { ws } = await this.requireRole(id, userId, 'owner');
    if (ws.kind === 'personal') throw badRequest('Your personal workspace cannot be deleted.', 'personal_workspace');
    const sub = await this.svc.entitlements.subscription(id);
    if (sub?.provider === 'stripe' && sub.provider_subscription_id && sub.status !== 'canceled') {
      await this.svc.billing.cancel(id, userId, false, meta).catch(() => undefined);
    }
    await this.svc.audit.log({ workspaceId: null, actorId: userId, action: 'workspace.delete', targetType: 'workspace', targetId: id, metadata: { name: ws.name }, meta });
    await this.ctx.db.exec('DELETE FROM workspaces WHERE id = $1', [id]);
  }

  // ------------------------------------------------------------ members

  async members(id: string, userId: string): Promise<Member[]> {
    await this.requireRole(id, userId, 'viewer');
    const rows = await this.ctx.db.query<{ user_id: string; email: string | null; name: string; avatar_url: string | null; role: Role; joined_at: Date }>(
      `SELECT m.user_id, u.email, u.name, u.avatar_url, m.role, m.joined_at FROM workspace_members m JOIN users u ON u.id = m.user_id
       WHERE m.workspace_id = $1 ORDER BY array_position(ARRAY['owner','admin','editor','commenter','viewer'], m.role), u.name`,
      [id],
    );
    return rows.map((r) => ({ userId: r.user_id, email: r.email, name: r.name, avatarUrl: r.avatar_url, role: r.role, joinedAt: isoNN(r.joined_at) }));
  }

  async updateMember(id: string, actorId: string, targetId: string, role: Role, meta: ReqMeta): Promise<Member> {
    const { role: actorRole } = await this.requireRole(id, actorId, 'admin');
    const result = await this.ctx.db.tx(async (tx) => {
      const current = await this.role(id, targetId, tx);
      if (!current) throw notFound('Member');
      if (current === role) return current;
      if (role === 'owner') {
        // Ownership transfer: only the owner can do it, and they become an admin.
        if (actorRole !== 'owner') throw forbidden('Only the owner can transfer ownership.');
        await tx.exec(`UPDATE workspace_members SET role = 'admin' WHERE workspace_id = $1 AND user_id = $2`, [id, actorId]);
        await tx.exec(`UPDATE workspaces SET owner_id = $2 WHERE id = $1`, [id, targetId]);
      } else {
        if (current === 'owner') throw forbidden('Transfer ownership before changing the owner’s role.');
        if (current === 'admin' && actorRole !== 'owner' && targetId !== actorId) throw forbidden('Only the owner can change an admin’s role.');
        if (role === 'admin' && actorRole !== 'owner') throw forbidden('Only the owner can make admins.');
        if (!usesSeat(current) && usesSeat(role)) await this.assertSeatAvailable(id, 1, tx);
      }
      await tx.exec(`UPDATE workspace_members SET role = $3 WHERE workspace_id = $1 AND user_id = $2`, [id, targetId, role]);
      return current;
    });
    await this.svc.audit.log({ workspaceId: id, actorId, action: 'member.role_change', targetType: 'user', targetId, metadata: { from: result, to: role }, meta });
    const m = (await this.members(id, actorId)).find((x) => x.userId === targetId);
    if (!m) throw notFound('Member');
    return m;
  }

  async removeMember(id: string, actorId: string, targetId: string, meta: ReqMeta): Promise<void> {
    const self = actorId === targetId;
    const { role: actorRole } = await this.requireRole(id, actorId, self ? 'viewer' : 'admin');
    const targetRole = await this.role(id, targetId);
    if (!targetRole) throw notFound('Member');
    if (targetRole === 'owner') throw forbidden('The owner cannot be removed. Transfer ownership first.');
    if (targetRole === 'admin' && !self && actorRole !== 'owner') throw forbidden('Only the owner can remove admins.');
    await this.ctx.db.exec('DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2', [id, targetId]);
    await this.svc.audit.log({ workspaceId: id, actorId, action: self ? 'member.leave' : 'member.remove', targetType: 'user', targetId, metadata: { role: targetRole }, meta });
  }

  // ------------------------------------------------------------ invitations

  async invitations(id: string, userId: string): Promise<Invitation[]> {
    await this.requireRole(id, userId, 'admin');
    const rows = await this.ctx.db.query<InvitationRow>(`SELECT * FROM invitations WHERE workspace_id = $1 AND accepted_at IS NULL ORDER BY created_at DESC`, [id]);
    return rows.map(toInvitation);
  }

  async invite(id: string, actorId: string, emails: string[], role: Role, meta: ReqMeta): Promise<Invitation[]> {
    const { ws, role: actorRole } = await this.requireRole(id, actorId, 'admin');
    if (ws.kind === 'personal') throw badRequest('Create a team workspace to invite people.', 'personal_workspace');
    if (role === 'owner') throw badRequest('Invite people as admin, editor, commenter or viewer.');
    if (role === 'admin' && actorRole !== 'owner') throw forbidden('Only the owner can invite admins.');
    const list = [...new Set(emails.map(normalizeEmail))].filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
    if (!list.length) throw badRequest('Enter at least one valid email address.');
    if (list.length > 100) throw badRequest('Invite at most 100 people at once.');

    const created: Array<{ row: InvitationRow; token: string }> = [];
    await this.ctx.db.tx(async (tx) => {
      await tx.exec('SELECT pg_advisory_xact_lock(hashtext($1))', [`seats:${id}`]);
      const fresh: string[] = [];
      for (const email of list) {
        const member = await tx.one(`SELECT 1 FROM workspace_members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = $1 AND u.email = $2`, [id, email]);
        if (member) continue;
        // Re-inviting replaces the earlier pending invitation.
        await tx.exec(`DELETE FROM invitations WHERE workspace_id = $1 AND email = $2 AND accepted_at IS NULL`, [id, email]);
        fresh.push(email);
      }
      if (usesSeat(role) && fresh.length) await this.assertSeatAvailable(id, fresh.length, tx);
      for (const email of fresh) {
        const token = randomToken(24);
        const row = (await tx.one<InvitationRow>(
          `INSERT INTO invitations (id, workspace_id, email, role, invited_by, token_hash, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
          [newId(), id, email, role, actorId, sha256(token), addDays(this.ctx.now(), 14)],
        ))!;
        created.push({ row, token });
      }
    });

    const inviter = await this.svc.users.get(actorId);
    for (const { row, token } of created) {
      const url = `${this.ctx.config.publicAppUrl}/#/invite/${encodeURIComponent(token)}`;
      const mail = mailLayout({
        title: `${inviter?.name ?? 'Someone'} invited you to ${ws.name} on Prototyle`,
        lines: [`You have been invited to join the workspace "${ws.name}" as ${row.role}.`, `${inviter?.name ?? '有人'} 邀请你以 ${row.role} 身份加入 Prototyle 团队空间「${ws.name}」。`, 'The invitation expires in 14 days.'],
        action: { label: 'Accept invitation / 接受邀请', url },
      });
      await this.svc.mail.send({ to: row.email, subject: `Join ${ws.name} on Prototyle`, ...mail });
      await this.svc.audit.log({ workspaceId: id, actorId, action: 'member.invite', targetType: 'invitation', targetId: row.id, metadata: { email: row.email, role: row.role }, meta });
    }
    if (created.length) {
      void this.svc.notifications.emit({
        event: 'member.invited',
        workspaceId: id,
        actorId,
        title: `${inviter?.name ?? 'Someone'} invited ${created.length === 1 ? created[0]!.row.email : `${created.length} people`} to ${ws.name}`,
        body: created.map((c) => c.row.email).join(', '),
        link: `${this.ctx.config.publicAppUrl}/#/workspaces/${id}/members`,
      });
    }
    return created.map((c) => toInvitation(c.row));
  }

  async revokeInvitation(id: string, actorId: string, invitationId: string, meta: ReqMeta): Promise<void> {
    await this.requireRole(id, actorId, 'admin');
    const n = await this.ctx.db.exec('DELETE FROM invitations WHERE id = $1 AND workspace_id = $2 AND accepted_at IS NULL', [invitationId, id]);
    if (!n) throw notFound('Invitation');
    await this.svc.audit.log({ workspaceId: id, actorId, action: 'member.invite_revoke', targetType: 'invitation', targetId: invitationId, meta });
  }

  /** Accept an invitation; the signed-in user's email must match the invited address. */
  async acceptInvitation(token: string, userId: string, meta: ReqMeta | null, q?: Queryable): Promise<Workspace> {
    const run = async (tx: Queryable) => {
      const inv = await tx.one<InvitationRow>('SELECT * FROM invitations WHERE token_hash = $1 FOR UPDATE', [sha256(token)]);
      if (!inv) throw notFound('Invitation', 'invitation_not_found');
      if (inv.accepted_at) throw new HttpError(410, 'invitation_used', 'This invitation has already been used.');
      if (inv.expires_at.getTime() < this.ctx.now().getTime()) throw new HttpError(410, 'invitation_expired', 'This invitation has expired. Ask for a new one.');
      const user = await this.svc.users.get(userId, tx);
      if (!user) throw notFound('User');
      if (!user.email || normalizeEmail(user.email) !== inv.email)
        throw forbidden(`This invitation was sent to ${inv.email}. Sign in with that address to accept it.`, 'invitation_email_mismatch');
      // Holding the token proves control of the mailbox.
      if (!user.email_verified) await tx.exec('UPDATE users SET email_verified = true WHERE id = $1', [userId]);
      const existing = await this.role(inv.workspace_id, userId, tx);
      if (!existing) {
        await tx.exec('INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, $3)', [inv.workspace_id, userId, inv.role]);
      }
      await tx.exec('UPDATE invitations SET accepted_at = now(), accepted_by = $2 WHERE id = $1', [inv.id, userId]);
      return { inv, user, role: existing ?? inv.role, joined: !existing };
    };
    const res = q ? await run(q) : await this.ctx.db.tx(run);
    const ws = (await this.row(res.inv.workspace_id, q))!;
    if (res.joined) {
      await this.svc.audit.log({ workspaceId: ws.id, actorId: userId, action: 'member.join', targetType: 'user', targetId: userId, metadata: { role: res.inv.role, invitationId: res.inv.id }, meta }, q);
      void this.svc.notifications.emit({
        event: 'member.joined',
        workspaceId: ws.id,
        actorId: userId,
        title: `${res.user.name} joined ${ws.name}`,
        body: `${res.user.name} accepted the invitation as ${res.inv.role}.`,
        link: `${this.ctx.config.publicAppUrl}/#/workspaces/${ws.id}/members`,
      });
    }
    return this.toWorkspace(ws, res.role as Role, q);
  }

  /** User ids of members with at least `min` role. */
  async memberIds(workspaceId: string, min: Role = 'viewer'): Promise<string[]> {
    const rows = await this.ctx.db.query<{ user_id: string; role: Role }>('SELECT user_id, role FROM workspace_members WHERE workspace_id = $1', [workspaceId]);
    return rows.filter((r) => roleAtLeast(r.role, min)).map((r) => r.user_id);
  }
}

interface InvitationRow {
  id: string;
  workspace_id: string;
  email: string;
  role: Role;
  invited_by: string | null;
  created_at: Date;
  expires_at: Date;
  accepted_at: Date | null;
}

function toInvitation(r: InvitationRow): Invitation {
  return {
    id: r.id,
    workspaceId: r.workspace_id,
    email: r.email,
    role: r.role,
    invitedBy: r.invited_by ?? '',
    createdAt: isoNN(r.created_at),
    expiresAt: isoNN(r.expires_at),
    accepted: !!r.accepted_at,
  };
}
