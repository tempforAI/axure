import { PLANS, planHas, type PlanFeature, type PlanId, type Subscription, type SubscriptionStatus, type BillingInterval, type Currency, type PaymentProvider } from '@prototyle/api';
import type { Ctx } from '../context';
import type { Queryable } from '../db/db';
import { planFeature } from '../lib/errors';
import { iso } from '../lib/time';

export interface SubscriptionRow {
  workspace_id: string;
  plan: PlanId;
  interval: BillingInterval | null;
  currency: Currency | null;
  seats: number;
  status: SubscriptionStatus;
  provider: PaymentProvider | null;
  provider_customer_id: string | null;
  provider_subscription_id: string | null;
  current_period_start: Date | null;
  current_period_end: Date | null;
  cancel_at_period_end: boolean;
  auto_renew: boolean;
  last_paid_amount: number | null;
  reminded_days: number | null;
  billing_email: string | null;
}

export interface Entitlement {
  plan: PlanId;
  /** Seats available for owner/admin/editor members; viewers and commenters are free. */
  seats: number;
  kind: 'personal' | 'team';
  sub: SubscriptionRow | null;
}

const LIVE: SubscriptionStatus[] = ['active', 'trialing', 'past_due'];
/** Stripe retries failed renewals for a while; keep the paid plan during that grace period. */
const PAST_DUE_GRACE_MS = 14 * 86_400_000;

export class EntitlementService {
  constructor(private ctx: Ctx) {}

  effectivePlan(sub: SubscriptionRow | null): PlanId {
    if (this.ctx.config.selfHosted) return 'enterprise';
    if (!sub || sub.plan === 'free' || !LIVE.includes(sub.status)) return 'free';
    const end = sub.current_period_end?.getTime();
    const now = this.ctx.now().getTime();
    if (end !== undefined) {
      const grace = sub.status === 'past_due' || sub.auto_renew ? PAST_DUE_GRACE_MS : 0;
      if (end + grace < now) return 'free';
    }
    return sub.plan;
  }

  seatsFor(kind: 'personal' | 'team', plan: PlanId, sub: SubscriptionRow | null): number {
    if (this.ctx.config.selfHosted) return this.ctx.config.selfHostedSeats;
    if (kind === 'personal') return 1;
    if (plan === 'free') return this.ctx.config.freeTeamSeats;
    if (plan === 'pro') return 1;
    return Math.max(sub?.seats ?? PLANS[plan].minSeats, 1);
  }

  async subscription(workspaceId: string, q: Queryable = this.ctx.db): Promise<SubscriptionRow | null> {
    return q.one<SubscriptionRow>('SELECT * FROM subscriptions WHERE workspace_id = $1', [workspaceId]);
  }

  async get(workspaceId: string, q: Queryable = this.ctx.db): Promise<Entitlement> {
    const row = await q.one<SubscriptionRow & { kind: 'personal' | 'team' }>(
      `SELECT s.*, w.kind FROM workspaces w LEFT JOIN subscriptions s ON s.workspace_id = w.id WHERE w.id = $1`,
      [workspaceId],
    );
    const sub = row && row.workspace_id ? row : null;
    const kind = row?.kind ?? 'personal';
    const plan = this.effectivePlan(sub);
    return { plan, seats: this.seatsFor(kind, plan, sub), kind, sub };
  }

  async has(workspaceId: string, feature: PlanFeature): Promise<boolean> {
    return planHas((await this.get(workspaceId)).plan, feature);
  }

  async require(workspaceId: string, feature: PlanFeature, label: string = feature): Promise<Entitlement> {
    const ent = await this.get(workspaceId);
    if (!planHas(ent.plan, feature)) throw planFeature(label);
    return ent;
  }

  toSubscription(workspaceId: string, sub: SubscriptionRow | null): Subscription {
    const plan = this.effectivePlan(sub);
    const expired = sub && sub.plan !== 'free' && plan === 'free';
    return {
      workspaceId,
      plan,
      interval: sub?.interval ?? null,
      currency: sub?.currency ?? null,
      seats: sub?.seats ?? 1,
      status: this.ctx.config.selfHosted ? 'active' : expired ? 'expired' : (sub?.status ?? 'none'),
      provider: sub?.provider ?? null,
      currentPeriodEnd: iso(sub?.current_period_end),
      cancelAtPeriodEnd: sub?.cancel_at_period_end ?? false,
      autoRenew: sub?.auto_renew ?? false,
    };
  }
}
