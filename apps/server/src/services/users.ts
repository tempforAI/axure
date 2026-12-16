import type { User } from '@prototyle/api';
import type { Ctx } from '../context';
import type { Queryable } from '../db/db';
import { newId, newSlug } from '../lib/crypto';
import { isoNN } from '../lib/time';

export interface UserRow {
  id: string;
  email: string | null;
  name: string;
  avatar_url: string | null;
  email_verified: boolean;
  locale: string;
  created_at: Date;
}

export const normalizeEmail = (e: string) => e.trim().toLowerCase();

export class UserService {
  constructor(private ctx: Ctx) {}

  async get(id: string, q: Queryable = this.ctx.db): Promise<UserRow | null> {
    return q.one<UserRow>('SELECT * FROM users WHERE id = $1', [id]);
  }

  async byEmail(email: string, q: Queryable = this.ctx.db): Promise<UserRow | null> {
    return q.one<UserRow>('SELECT * FROM users WHERE email = $1', [normalizeEmail(email)]);
  }

  async providers(userId: string, q: Queryable = this.ctx.db): Promise<string[]> {
    const rows = await q.query<{ provider: string }>(
      `SELECT 'password' AS provider FROM password_credentials WHERE user_id = $1
       UNION SELECT DISTINCT provider FROM user_identities WHERE user_id = $1`,
      [userId],
    );
    const order = ['password', 'google', 'apple', 'wechat', 'alipay', 'facebook', 'github', 'microsoft', 'sso'];
    return rows.map((r) => r.provider).sort((a, b) => order.indexOf(a) - order.indexOf(b));
  }

  async toUser(row: UserRow, q: Queryable = this.ctx.db): Promise<User> {
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      avatarUrl: row.avatar_url,
      emailVerified: row.email_verified,
      locale: row.locale,
      createdAt: isoNN(row.created_at),
      providers: await this.providers(row.id, q),
    };
  }

  async getUser(id: string): Promise<User | null> {
    const row = await this.get(id);
    return row ? this.toUser(row) : null;
  }

  /** Create a user with a personal workspace. Must run inside a transaction. */
  async create(tx: Queryable, input: { email: string | null; name: string; emailVerified: boolean; locale?: string; avatarUrl?: string | null }): Promise<UserRow> {
    const id = newId();
    const name = input.name.trim().slice(0, 100) || (input.email ? input.email.split('@')[0]! : 'User');
    const user = (await tx.one<UserRow>(
      `INSERT INTO users (id, email, name, avatar_url, email_verified, locale) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [id, input.email ? normalizeEmail(input.email) : null, name, input.avatarUrl ?? null, input.emailVerified, input.locale ?? 'en'],
    ))!;
    const wsId = newId();
    await tx.exec(`INSERT INTO workspaces (id, name, slug, kind, owner_id) VALUES ($1, $2, $3, 'personal', $4)`, [wsId, name, `u-${newSlug(12)}`, id]);
    await tx.exec(`INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')`, [wsId, id]);
    await tx.exec(`INSERT INTO subscriptions (workspace_id) VALUES ($1)`, [wsId]);
    return user;
  }

  async update(id: string, patch: { name?: string; avatarUrl?: string | null; locale?: string }): Promise<UserRow> {
    const row = await this.ctx.db.one<UserRow>(
      `UPDATE users SET name = COALESCE($2, name), avatar_url = CASE WHEN $5 THEN $3 ELSE avatar_url END, locale = COALESCE($4, locale), updated_at = now() WHERE id = $1 RETURNING *`,
      [id, patch.name ?? null, patch.avatarUrl ?? null, patch.locale ?? null, patch.avatarUrl !== undefined],
    );
    return row!;
  }

  async personalWorkspaceId(userId: string, q: Queryable = this.ctx.db): Promise<string | null> {
    const r = await q.one<{ id: string }>(`SELECT id FROM workspaces WHERE owner_id = $1 AND kind = 'personal'`, [userId]);
    return r?.id ?? null;
  }
}
