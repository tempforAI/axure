import Stripe from 'stripe';
import { PLANS, priceFor, type BillingInterval, type BillingOverview, type CheckoutRequest, type CheckoutResponse, type Currency, type EnterpriseLeadRequest, type Invoice, type OrderStatus, type PaymentProvider, type PlanId } from '@prototyle/api';
import { enabledPaymentProviders } from '../../config';
import type { Ctx, ReqMeta } from '../../context';
import type { Queryable } from '../../db/db';
import { AlipayClient, AlipayError, alipayTimestamp } from '../../lib/alipay';
import { hmacSha256, newId, safeEqual } from '../../lib/crypto';
import { badRequest, conflict, HttpError, notConfigured, notFound } from '../../lib/errors';
import { escapeHtml, mailLayout } from '../../lib/mailer';
import { addInterval, addMs, DAY, iso, isoNN, MINUTE } from '../../lib/time';
import { WechatPayClient, WechatPayError, type WechatTransaction } from '../../lib/wechatpay';
import type { SubscriptionRow } from '../entitlements';
import type { Services } from '../index';

export interface OrderRow {
  id: string;
  workspace_id: string;
  user_id: string | null;
  provider: PaymentProvider;
  kind: 'new' | 'renew' | 'upgrade' | 'seats' | 'subscription';
  plan: PlanId;
  interval: BillingInterval;
  currency: Currency;
  seats: number;
  amount: number;
  status: OrderStatus['status'];
  provider_ref: string | null;
  code_url: string | null;
  expires_at: Date;
  paid_at: Date | null;
  created_at: Date;
}

interface InvoiceRow {
  id: string;
  workspace_id: string;
  number: string;
  amount: number;
  currency: Currency;
  status: Invoice['status'];
  provider: PaymentProvider;
  description: string;
  period_start: Date | null;
  period_end: Date | null;
  issued_at: Date;
  bill_to: { name?: string; email?: string };
}

const PREPAID: PaymentProvider[] = ['wechatpay', 'alipay'];
const yuan = (fen: number) => (fen / 100).toFixed(2);

export class BillingService {
  private stripeClient: Stripe | null = null;
  private wechat: WechatPayClient | null = null;
  private alipay: AlipayClient | null = null;

  constructor(
    private ctx: Ctx,
    private svc: Services,
  ) {}

  // ------------------------------------------------------------ provider clients

  get stripe(): Stripe {
    if (!this.ctx.config.stripe) throw notConfigured('Stripe');
    this.stripeClient ??= new Stripe(this.ctx.config.stripe.secretKey, { httpClient: Stripe.createFetchHttpClient(this.ctx.fetch), maxNetworkRetries: 2, appInfo: { name: 'Prototyle' } });
    return this.stripeClient;
  }

  get wechatpay(): WechatPayClient {
    if (!this.ctx.config.wechatpay) throw notConfigured('WeChat Pay');
    this.wechat ??= new WechatPayClient(this.ctx.config.wechatpay, this.ctx.fetch, this.ctx.now);
    return this.wechat;
  }

  get alipayClient(): AlipayClient {
    if (!this.ctx.config.alipay) throw notConfigured('Alipay');
    this.alipay ??= new AlipayClient(this.ctx.config.alipay, this.ctx.fetch, this.ctx.now);
    return this.alipay;
  }

  private notifyUrl(provider: 'wechatpay' | 'alipay'): string {
    return `${this.ctx.config.publicApiUrl}/api/v1/billing/webhooks/${provider}`;
  }

  // ------------------------------------------------------------ overview

  async overview(workspaceId: string, userId: string): Promise<BillingOverview> {
    await this.svc.workspaces.requireRole(workspaceId, userId, 'admin');
    return this.buildOverview(workspaceId);
  }

  async buildOverview(workspaceId: string): Promise<BillingOverview> {
    const sub = await this.svc.entitlements.subscription(workspaceId);
    const invoices = await this.ctx.db.query<InvoiceRow>('SELECT * FROM invoices WHERE workspace_id = $1 ORDER BY issued_at DESC LIMIT 50', [workspaceId]);
    const u = (await this.ctx.db.one<{ projects: number; bytes: number; shares: number; members: number }>(
      `SELECT (SELECT count(*) FROM projects WHERE workspace_id = $1)::int AS projects,
              (SELECT COALESCE(sum(size), 0) FROM projects WHERE workspace_id = $1)::bigint AS bytes,
              (SELECT count(*) FROM shares WHERE workspace_id = $1)::int AS shares,
              (SELECT count(*) FROM workspace_members WHERE workspace_id = $1)::int AS members`,
      [workspaceId],
    ))!;
    return {
      subscription: this.svc.entitlements.toSubscription(workspaceId, sub),
      invoices: invoices.map((r) => this.toInvoice(r)),
      usage: { projects: u.projects, storageMb: Math.round((Number(u.bytes) / 1048576) * 100) / 100, shares: u.shares, members: u.members },
      providers: enabledPaymentProviders(this.ctx.config),
    };
  }

  // ------------------------------------------------------------ checkout

  async checkout(workspaceId: string, userId: string, req: CheckoutRequest, meta: ReqMeta): Promise<CheckoutResponse> {
    const { ws } = await this.svc.workspaces.requireRole(workspaceId, userId, 'admin');
    if (this.ctx.config.selfHosted) throw badRequest('Billing is disabled on self-hosted servers.', 'self_hosted');
    if (!enabledPaymentProviders(this.ctx.config).includes(req.provider)) throw notConfigured(req.provider);
    const plan = PLANS[req.plan];
    if (!plan || plan.contactSales || req.plan === ('free' as PlanId)) throw badRequest('Choose the Pro or Team plan.', 'invalid_plan');
    if (req.plan === 'team' && ws.kind !== 'team') throw badRequest('The Team plan is for team workspaces. Create a team workspace first.', 'team_workspace_required');
    if (PREPAID.includes(req.provider) && req.currency !== 'cny') throw badRequest('WeChat Pay and Alipay charge in CNY.', 'invalid_currency');
    const seats = plan.perSeat ? Math.max(plan.minSeats, Math.floor(req.seats ?? plan.minSeats)) : 1;
    if (seats > 10_000) throw badRequest('Contact sales for more than 10,000 seats.');
    const used = await this.svc.workspaces.seatsUsed(workspaceId);
    if (plan.perSeat && seats < used) throw badRequest(`This workspace already uses ${used} editor seats.`, 'seats_below_usage', { used });
    const returnUrl = req.returnUrl && this.svc.redirects.isAllowedRedirect(req.returnUrl) ? req.returnUrl : `${this.ctx.config.publicAppUrl}/#/workspaces/${workspaceId}/billing`;
    const sub = await this.svc.entitlements.subscription(workspaceId);
    const live = sub ? this.svc.entitlements.effectivePlan(sub) !== 'free' : false;

    await this.svc.audit.log({ workspaceId, actorId: userId, action: 'billing.checkout', targetType: 'workspace', targetId: workspaceId, metadata: { plan: req.plan, interval: req.interval, seats, provider: req.provider }, meta });

    if (req.provider === 'stripe') {
      if (live && sub?.provider === 'stripe' && sub.status !== 'canceled') throw conflict('This workspace already has a card subscription. Change the plan or seats instead.', 'active_subscription');
      return this.stripeCheckout(workspaceId, userId, req.plan as 'pro' | 'team', req.interval, req.currency, seats, returnUrl);
    }
    if (live && sub?.provider === 'stripe' && !sub.cancel_at_period_end) throw conflict('Cancel the card subscription before paying with WeChat Pay or Alipay.', 'active_subscription');

    const quote = this.quotePrepaid(sub, live, req.plan as 'pro' | 'team', req.interval, seats);
    const order = await this.createOrder({ workspaceId, userId, provider: req.provider, kind: quote.kind, plan: req.plan, interval: req.interval, currency: 'cny', seats, amount: quote.amount });
    const subject = this.describe(req.plan, req.interval, seats, quote.kind);
    try {
      if (req.provider === 'wechatpay') {
        if (req.mode === 'h5') {
          const r = await this.wechatpay.h5({ outTradeNo: order.id, description: subject, amount: order.amount, notifyUrl: this.notifyUrl('wechatpay'), expiresAt: order.expires_at, clientIp: meta.ip, attach: workspaceId });
          await this.ctx.db.exec('UPDATE orders SET code_url = $2 WHERE id = $1', [order.id, r.h5_url]);
          return { kind: 'redirect', url: `${r.h5_url}${r.h5_url.includes('?') ? '&' : '?'}redirect_url=${encodeURIComponent(this.svc.redirects.withParams(returnUrl, { order: order.id }))}`, orderId: order.id };
        }
        const r = await this.wechatpay.native({ outTradeNo: order.id, description: subject, amount: order.amount, notifyUrl: this.notifyUrl('wechatpay'), expiresAt: order.expires_at, attach: workspaceId });
        await this.ctx.db.exec('UPDATE orders SET code_url = $2 WHERE id = $1', [order.id, r.code_url]);
        return { kind: 'qrcode', codeUrl: r.code_url, orderId: order.id, amount: order.amount, currency: 'cny', expiresAt: isoNN(order.expires_at) };
      }
      // Alipay
      const biz = { out_trade_no: order.id, total_amount: yuan(order.amount), subject, time_expire: alipayTimestamp(order.expires_at) };
      if (req.mode === 'qrcode') {
        const r = await this.alipayClient.call<{ qr_code: string }>('alipay.trade.precreate', { notify_url: this.notifyUrl('alipay') }, biz);
        await this.ctx.db.exec('UPDATE orders SET code_url = $2 WHERE id = $1', [order.id, r.qr_code]);
        return { kind: 'qrcode', codeUrl: r.qr_code, orderId: order.id, amount: order.amount, currency: 'cny', expiresAt: isoNN(order.expires_at) };
      }
      const url = this.alipayClient.pageUrl(
        'alipay.trade.page.pay',
        { notify_url: this.notifyUrl('alipay'), return_url: this.svc.redirects.withParams(returnUrl, { order: order.id }) },
        { ...biz, product_code: 'FAST_INSTANT_TRADE_PAY' },
      );
      return { kind: 'redirect', url, orderId: order.id };
    } catch (err) {
      await this.ctx.db.exec(`UPDATE orders SET status = 'failed' WHERE id = $1`, [order.id]);
      if (err instanceof WechatPayError || err instanceof AlipayError) throw new HttpError(502, 'payment_provider_error', `The payment provider rejected the order: ${err.message}`);
      throw err;
    }
  }

  /** Price a prepaid (WeChat Pay / Alipay) purchase given the current subscription. */
  quotePrepaid(sub: SubscriptionRow | null, live: boolean, plan: 'pro' | 'team', interval: BillingInterval, seats: number): { kind: OrderRow['kind']; amount: number } {
    const full = priceFor(plan, interval, 'cny', seats)!;
    const prepaidLive = live && sub && sub.provider && PREPAID.includes(sub.provider) && sub.current_period_end && sub.current_period_start;
    if (!prepaidLive) return { kind: 'new', amount: full };
    const now = this.ctx.now().getTime();
    const start = sub.current_period_start!.getTime();
    const end = sub.current_period_end!.getTime();
    const remaining = Math.min(1, Math.max(0, (end - now) / Math.max(1, end - start)));
    if (sub.plan === plan && sub.interval === interval) {
      if (seats > sub.seats && PLANS[plan].perSeat) {
        const unit = PLANS[plan].prices!.cny[interval];
        return { kind: 'seats', amount: Math.max(1, Math.round(unit * (seats - sub.seats) * remaining)) };
      }
      return { kind: 'renew', amount: full };
    }
    // Plan or interval change: start a new period now, crediting the unused part of the last payment.
    const credit = Math.round((sub.last_paid_amount ?? 0) * remaining);
    return { kind: 'upgrade', amount: Math.max(1, full - credit) };
  }

  private describe(plan: PlanId, interval: BillingInterval, seats: number, kind: OrderRow['kind']): string {
    const p = PLANS[plan];
    const base = `Prototyle ${p.name} (${p.nameZh}) · ${interval === 'year' ? '1 year / 1年' : '1 month / 1个月'}${p.perSeat ? ` · ${seats} seats / 席位` : ''}`;
    return kind === 'seats' ? `Prototyle ${p.name} · add seats to ${seats} / 增加席位` : base;
  }

  private async createOrder(o: { workspaceId: string; userId: string; provider: PaymentProvider; kind: OrderRow['kind']; plan: PlanId; interval: BillingInterval; currency: Currency; seats: number; amount: number }): Promise<OrderRow> {
    // Doubles as WeChat Pay's out_trade_no: 6-32 characters of letters and digits.
    const id = `PT${newId(20)}`;
    return (await this.ctx.db.one<OrderRow>(
      `INSERT INTO orders (id, workspace_id, user_id, provider, kind, plan, interval, currency, seats, amount, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
      [id, o.workspaceId, o.userId, o.provider, o.kind, o.plan, o.interval, o.currency, o.seats, o.amount, addMs(this.ctx.now(), this.ctx.config.orderTtlMinutes * MINUTE)],
    ))!;
  }

  private stripePriceKey(plan: 'pro' | 'team', interval: BillingInterval, currency: Currency) {
    return `${plan}.${interval}.${currency}`;
  }

  private stripeLineItem(plan: 'pro' | 'team', interval: BillingInterval, currency: Currency, seats: number): Stripe.Checkout.SessionCreateParams.LineItem {
    const priceId = this.ctx.config.stripe?.prices[this.stripePriceKey(plan, interval, currency)];
    const quantity = PLANS[plan].perSeat ? seats : 1;
    if (priceId) return { price: priceId, quantity };
    return {
      quantity,
      price_data: {
        currency,
        unit_amount: PLANS[plan].prices![currency][interval],
        recurring: { interval },
        product_data: { name: `Prototyle ${PLANS[plan].name}`, metadata: { plan } },
        tax_behavior: 'exclusive',
      },
    };
  }

  private async stripeCheckout(workspaceId: string, userId: string, plan: 'pro' | 'team', interval: BillingInterval, currency: Currency, seats: number, returnUrl: string): Promise<CheckoutResponse> {
    const order = await this.createOrder({ workspaceId, userId, provider: 'stripe', kind: 'subscription', plan, interval, currency, seats, amount: priceFor(plan, interval, currency, seats)! });
    const sub = await this.svc.entitlements.subscription(workspaceId);
    const user = await this.svc.users.get(userId);
    const session = await this.stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [this.stripeLineItem(plan, interval, currency, seats)],
      success_url: this.svc.redirects.withParams(returnUrl, { checkout: 'success', order: order.id }),
      cancel_url: this.svc.redirects.withParams(returnUrl, { checkout: 'canceled', order: order.id }),
      client_reference_id: order.id,
      customer: sub?.provider_customer_id ?? undefined,
      customer_email: sub?.provider_customer_id ? undefined : (user?.email ?? undefined),
      metadata: { workspaceId, orderId: order.id, plan },
      subscription_data: { metadata: { workspaceId, plan } },
      allow_promotion_codes: true,
      automatic_tax: this.ctx.config.stripe?.automaticTax ? { enabled: true } : undefined,
      locale: currency === 'cny' ? 'zh' : 'auto',
    });
    await this.ctx.db.exec('UPDATE orders SET provider_ref = $2 WHERE id = $1', [order.id, session.id]);
    if (!session.url) throw new HttpError(502, 'payment_provider_error', 'Stripe did not return a checkout URL.');
    return { kind: 'redirect', url: session.url, orderId: order.id };
  }

  // ------------------------------------------------------------ orders

  async orderStatus(orderId: string, userId: string): Promise<OrderStatus> {
    let order = await this.ctx.db.one<OrderRow>('SELECT * FROM orders WHERE id = $1', [orderId]);
    if (!order) throw notFound('Order');
    await this.svc.workspaces.requireRole(order.workspace_id, userId, 'admin');
    // The async notification may be late or lost: ask the provider directly.
    if (order.status === 'pending' && this.ctx.now().getTime() - order.created_at.getTime() > 3000) {
      try {
        if (order.provider === 'wechatpay' && this.ctx.config.wechatpay) {
          const tx = await this.wechatpay.query(order.id);
          if (tx.trade_state === 'SUCCESS') await this.handleWechatTransaction(tx);
          else if (tx.trade_state === 'CLOSED' || tx.trade_state === 'PAYERROR') await this.ctx.db.exec(`UPDATE orders SET status = 'failed' WHERE id = $1 AND status = 'pending'`, [order.id]);
        } else if (order.provider === 'alipay' && this.ctx.config.alipay) {
          const r = await this.alipayClient.call<{ trade_status?: string; total_amount?: string; trade_no?: string }>('alipay.trade.query', {}, { out_trade_no: order.id });
          if ((r.trade_status === 'TRADE_SUCCESS' || r.trade_status === 'TRADE_FINISHED') && r.total_amount === yuan(order.amount)) await this.markPrepaidPaid(order.id, r.trade_no ?? null, r);
          else if (r.trade_status === 'TRADE_CLOSED') await this.ctx.db.exec(`UPDATE orders SET status = 'failed' WHERE id = $1 AND status = 'pending'`, [order.id]);
        }
      } catch (err) {
        this.ctx.log.warn({ err, orderId }, 'order status query failed');
      }
      order = (await this.ctx.db.one<OrderRow>('SELECT * FROM orders WHERE id = $1', [orderId]))!;
    }
    const status = order.status === 'pending' && order.expires_at < this.ctx.now() ? 'expired' : order.status;
    return { orderId: order.id, status, plan: order.plan, amount: order.amount, currency: order.currency };
  }

  /** Mark a prepaid order paid exactly once and extend the subscription. */
  async markPrepaidPaid(orderId: string, providerRef: string | null, raw: unknown): Promise<boolean> {
    const result = await this.ctx.db.tx(async (tx) => {
      const order = await tx.one<OrderRow>(`UPDATE orders SET status = 'paid', paid_at = now(), provider_ref = COALESCE($2, provider_ref), raw = $3 WHERE id = $1 AND status IN ('pending', 'expired', 'failed') RETURNING *`, [
        orderId,
        providerRef,
        JSON.stringify(raw ?? null),
      ]);
      if (!order) return null;
      const sub = await tx.one<SubscriptionRow>('SELECT * FROM subscriptions WHERE workspace_id = $1 FOR UPDATE', [order.workspace_id]);
      const now = this.ctx.now();
      let start = now;
      let end = addInterval(now, order.interval);
      if (order.kind === 'renew' && sub?.current_period_end && sub.current_period_end > now && sub.plan === order.plan) {
        start = sub.current_period_start ?? now;
        end = addInterval(sub.current_period_end, order.interval);
      } else if (order.kind === 'seats' && sub?.current_period_end && sub.current_period_start) {
        start = sub.current_period_start;
        end = sub.current_period_end;
      }
      const paidForPeriod = order.kind === 'seats' ? (sub?.last_paid_amount ?? 0) + order.amount : order.amount;
      await tx.exec(
        `INSERT INTO subscriptions (workspace_id, plan, interval, currency, seats, status, provider, current_period_start, current_period_end, cancel_at_period_end, auto_renew, last_paid_amount, reminded_days, updated_at)
         VALUES ($1, $2, $3, $4, $5, 'active', $6, $7, $8, false, false, $9, NULL, now())
         ON CONFLICT (workspace_id) DO UPDATE SET plan = $2, interval = $3, currency = $4, seats = $5, status = 'active', provider = $6,
           current_period_start = $7, current_period_end = $8, cancel_at_period_end = false, auto_renew = false, last_paid_amount = $9, reminded_days = NULL,
           provider_subscription_id = NULL, updated_at = now()`,
        [order.workspace_id, order.plan, order.interval, order.currency, order.seats, order.provider, start, end, paidForPeriod],
      );
      const invoice = await this.createInvoice(tx, {
        workspaceId: order.workspace_id,
        amount: order.amount,
        currency: order.currency,
        provider: order.provider,
        description: this.describe(order.plan, order.interval, order.seats, order.kind),
        periodStart: start,
        periodEnd: end,
        orderId: order.id,
        providerInvoiceId: null,
      });
      return { order, invoice, end };
    });
    if (!result) return false;
    await this.svc.audit.log({ workspaceId: result.order.workspace_id, actorId: result.order.user_id, action: 'billing.paid', targetType: 'order', targetId: orderId, metadata: { amount: result.order.amount, provider: result.order.provider, plan: result.order.plan } });
    void this.svc.notifications.emit({
      event: 'billing.paid',
      workspaceId: result.order.workspace_id,
      title: `Payment received: ${PLANS[result.order.plan].name} plan`,
      body: `¥${yuan(result.order.amount)} · valid until ${result.end.toISOString().slice(0, 10)} · invoice ${result.invoice.number}`,
      link: `${this.ctx.config.publicAppUrl}/#/workspaces/${result.order.workspace_id}/billing`,
    });
    return true;
  }

  // ------------------------------------------------------------ webhooks

  async handleWechatNotification(headers: Record<string, string | string[] | undefined>, rawBody: string): Promise<void> {
    const { notification, transaction } = this.wechatpay.parseNotification(headers, rawBody);
    if (notification.event_type !== 'TRANSACTION.SUCCESS') return;
    await this.handleWechatTransaction(transaction);
  }

  private async handleWechatTransaction(tx: WechatTransaction): Promise<void> {
    if (tx.trade_state !== 'SUCCESS') return;
    if (tx.mchid !== this.wechatpay.mchId || tx.appid !== this.wechatpay.appId) throw new HttpError(400, 'mismatch', 'Merchant or app id mismatch.');
    const order = await this.ctx.db.one<OrderRow>('SELECT * FROM orders WHERE id = $1 AND provider = $2', [tx.out_trade_no, 'wechatpay']);
    if (!order) throw notFound('Order');
    if (tx.amount?.total !== order.amount) {
      this.ctx.log.error({ orderId: order.id, expected: order.amount, got: tx.amount?.total }, 'WeChat Pay amount mismatch');
      throw new HttpError(400, 'amount_mismatch', 'Amount mismatch.');
    }
    await this.markPrepaidPaid(order.id, tx.transaction_id ?? null, tx);
  }

  /** Returns true when the notification was valid (Alipay expects "success"). */
  async handleAlipayNotification(params: Record<string, string>): Promise<boolean> {
    if (!this.alipayClient.verifyNotification(params)) return false;
    const order = await this.ctx.db.one<OrderRow>('SELECT * FROM orders WHERE id = $1 AND provider = $2', [params.out_trade_no ?? '', 'alipay']);
    if (!order) return false;
    if (params.total_amount !== yuan(order.amount)) {
      this.ctx.log.error({ orderId: order.id, expected: yuan(order.amount), got: params.total_amount }, 'Alipay amount mismatch');
      return false;
    }
    if (params.trade_status === 'TRADE_SUCCESS' || params.trade_status === 'TRADE_FINISHED') await this.markPrepaidPaid(order.id, params.trade_no ?? null, params);
    else if (params.trade_status === 'TRADE_CLOSED') await this.ctx.db.exec(`UPDATE orders SET status = 'failed' WHERE id = $1 AND status = 'pending'`, [order.id]);
    return true;
  }

  /** Verify and process a Stripe webhook (raw body + Stripe-Signature header). */
  async handleStripeWebhook(rawBody: Buffer | string, signature: string | undefined): Promise<string> {
    const secret = this.ctx.config.stripe?.webhookSecret;
    if (!secret) throw notConfigured('Stripe webhooks');
    let event: Stripe.Event;
    try {
      event = this.stripe.webhooks.constructEvent(rawBody, signature ?? '', secret);
    } catch (err) {
      throw new HttpError(400, 'invalid_signature', `Stripe signature verification failed: ${(err as Error).message}`);
    }
    switch (event.type) {
      case 'checkout.session.completed': {
        const s = event.data.object as Stripe.Checkout.Session;
        const workspaceId = s.metadata?.workspaceId;
        const orderId = s.metadata?.orderId ?? s.client_reference_id;
        if (orderId) await this.ctx.db.exec(`UPDATE orders SET status = 'paid', paid_at = now(), provider_ref = $2 WHERE id = $1 AND status <> 'paid'`, [orderId, s.id]);
        if (workspaceId && s.customer) {
          await this.ctx.db.exec(`INSERT INTO subscriptions (workspace_id) VALUES ($1) ON CONFLICT DO NOTHING`, [workspaceId]);
          await this.ctx.db.exec(`UPDATE subscriptions SET provider_customer_id = $2, billing_email = COALESCE($3, billing_email) WHERE workspace_id = $1`, [
            workspaceId,
            typeof s.customer === 'string' ? s.customer : s.customer.id,
            s.customer_details?.email ?? null,
          ]);
        }
        if (s.subscription) {
          const sub = typeof s.subscription === 'string' ? await this.stripe.subscriptions.retrieve(s.subscription) : s.subscription;
          await this.syncStripeSubscription(sub, workspaceId);
        }
        break;
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        await this.syncStripeSubscription(event.data.object as Stripe.Subscription, undefined, event.type === 'customer.subscription.deleted');
        break;
      case 'invoice.paid':
      case 'invoice.payment_succeeded':
        await this.recordStripeInvoice(event.data.object as Stripe.Invoice, true);
        break;
      case 'invoice.payment_failed':
        await this.recordStripeInvoice(event.data.object as Stripe.Invoice, false);
        break;
      default:
        break;
    }
    return event.type;
  }

  async syncStripeSubscription(sub: Stripe.Subscription, workspaceIdHint?: string, deleted = false): Promise<void> {
    let workspaceId = sub.metadata?.workspaceId || workspaceIdHint;
    if (!workspaceId) {
      const r = await this.ctx.db.one<{ workspace_id: string }>('SELECT workspace_id FROM subscriptions WHERE provider_subscription_id = $1', [sub.id]);
      workspaceId = r?.workspace_id;
    }
    if (!workspaceId || !(await this.svc.workspaces.row(workspaceId))) {
      this.ctx.log.warn({ subscription: sub.id }, 'Stripe subscription for unknown workspace');
      return;
    }
    const item = sub.items?.data?.[0];
    const plan = (sub.metadata?.plan as PlanId | undefined) ?? ((item?.price?.metadata?.plan as PlanId | undefined) ?? 'pro');
    const statusMap: Record<string, SubscriptionRow['status']> = { active: 'active', trialing: 'trialing', past_due: 'past_due', unpaid: 'past_due', canceled: 'canceled', incomplete: 'past_due', incomplete_expired: 'expired', paused: 'past_due' };
    const status = deleted ? 'canceled' : (statusMap[sub.status] ?? 'past_due');
    const periodEnd = (sub as unknown as { current_period_end?: number }).current_period_end ?? (item as unknown as { current_period_end?: number } | undefined)?.current_period_end;
    const periodStart = (sub as unknown as { current_period_start?: number }).current_period_start ?? (item as unknown as { current_period_start?: number } | undefined)?.current_period_start;
    const before = await this.svc.entitlements.subscription(workspaceId);
    await this.ctx.db.exec(`INSERT INTO subscriptions (workspace_id) VALUES ($1) ON CONFLICT DO NOTHING`, [workspaceId]);
    await this.ctx.db.exec(
      `UPDATE subscriptions SET plan = $2, interval = $3, currency = $4, seats = $5, status = $6, provider = 'stripe', provider_customer_id = $7, provider_subscription_id = $8,
         current_period_start = $9, current_period_end = $10, cancel_at_period_end = $11, auto_renew = $12, last_paid_amount = COALESCE($13, last_paid_amount), updated_at = now()
       WHERE workspace_id = $1`,
      [
        workspaceId,
        deleted ? 'free' : PLANS[plan] ? plan : 'pro',
        item?.price?.recurring?.interval === 'year' ? 'year' : 'month',
        sub.currency === 'cny' ? 'cny' : 'usd',
        item?.quantity ?? 1,
        status,
        typeof sub.customer === 'string' ? sub.customer : sub.customer.id,
        sub.id,
        periodStart ? new Date(periodStart * 1000) : null,
        periodEnd ? new Date(periodEnd * 1000) : null,
        !!sub.cancel_at_period_end,
        !deleted && !sub.cancel_at_period_end,
        item?.price?.unit_amount != null ? item.price.unit_amount * (item.quantity ?? 1) : null,
      ],
    );
    if (before?.status !== status || before?.plan !== plan) {
      await this.svc.audit.log({ workspaceId, actorId: null, action: 'billing.subscription_sync', targetType: 'subscription', targetId: sub.id, metadata: { plan, status, provider: 'stripe' } });
    }
  }

  private async recordStripeInvoice(inv: Stripe.Invoice, paid: boolean): Promise<void> {
    const subId = typeof inv.subscription === 'string' ? inv.subscription : (inv.subscription?.id ?? null);
    const customer = typeof inv.customer === 'string' ? inv.customer : (inv.customer?.id ?? null);
    const row = await this.ctx.db.one<{ workspace_id: string; plan: PlanId }>(
      'SELECT workspace_id, plan FROM subscriptions WHERE ($1::text IS NOT NULL AND provider_subscription_id = $1) OR ($2::text IS NOT NULL AND provider_customer_id = $2) LIMIT 1',
      [subId, customer],
    );
    const workspaceId = row?.workspace_id ?? (inv.subscription_details?.metadata?.workspaceId as string | undefined);
    if (!workspaceId) return;
    const link = `${this.ctx.config.publicAppUrl}/#/workspaces/${workspaceId}/billing`;
    if (!paid) {
      await this.ctx.db.exec(`UPDATE subscriptions SET status = 'past_due', updated_at = now() WHERE workspace_id = $1`, [workspaceId]);
      void this.svc.notifications.emit({ event: 'billing.failed', workspaceId, title: 'Payment failed / 扣款失败', body: 'We could not charge your card. Update your payment method to keep your plan.', link });
      return;
    }
    const line = inv.lines?.data?.[0];
    const created = await this.ctx.db.tx(async (tx) => {
      const exists = await tx.one('SELECT 1 FROM invoices WHERE provider_invoice_id = $1', [inv.id]);
      if (exists) return null;
      return this.createInvoice(tx, {
        workspaceId,
        amount: inv.amount_paid,
        currency: inv.currency === 'cny' ? 'cny' : 'usd',
        provider: 'stripe',
        description: line?.description ?? `Prototyle ${PLANS[row?.plan ?? 'pro'].name}`,
        periodStart: line?.period?.start ? new Date(line.period.start * 1000) : null,
        periodEnd: line?.period?.end ? new Date(line.period.end * 1000) : null,
        orderId: null,
        providerInvoiceId: inv.id,
        email: inv.customer_email ?? null,
      });
    });
    if (created && inv.amount_paid > 0) {
      void this.svc.notifications.emit({
        event: 'billing.paid',
        workspaceId,
        title: 'Payment received / 付款成功',
        body: `${(inv.amount_paid / 100).toFixed(2)} ${inv.currency.toUpperCase()} · invoice ${created.number}`,
        link,
      });
    }
  }

  // ------------------------------------------------------------ invoices

  private async createInvoice(
    tx: Queryable,
    i: { workspaceId: string; amount: number; currency: Currency; provider: PaymentProvider; description: string; periodStart: Date | null; periodEnd: Date | null; orderId: string | null; providerInvoiceId: string | null; email?: string | null },
  ): Promise<InvoiceRow> {
    const year = this.ctx.now().getUTCFullYear();
    const counter = (await tx.one<{ last: number }>(`INSERT INTO invoice_counters (year, last) VALUES ($1, 1) ON CONFLICT (year) DO UPDATE SET last = invoice_counters.last + 1 RETURNING last`, [year]))!;
    const number = `PT-${year}-${String(counter.last).padStart(6, '0')}`;
    const ws = await tx.one<{ name: string; email: string | null; billing_email: string | null }>(
      `SELECT w.name, u.email, s.billing_email FROM workspaces w LEFT JOIN users u ON u.id = w.owner_id LEFT JOIN subscriptions s ON s.workspace_id = w.id WHERE w.id = $1`,
      [i.workspaceId],
    );
    return (await tx.one<InvoiceRow>(
      `INSERT INTO invoices (id, workspace_id, number, amount, currency, status, provider, description, period_start, period_end, order_id, provider_invoice_id, bill_to)
       VALUES ($1, $2, $3, $4, $5, 'paid', $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
      [newId(), i.workspaceId, number, i.amount, i.currency, i.provider, i.description, i.periodStart, i.periodEnd, i.orderId, i.providerInvoiceId, JSON.stringify({ name: ws?.name, email: i.email ?? ws?.billing_email ?? ws?.email })],
    ))!;
  }

  invoiceSignature(id: string): string {
    return hmacSha256(Buffer.from(this.ctx.config.jwtSecret), `invoice:${id}`).toString('hex').slice(0, 40);
  }

  toInvoice(r: InvoiceRow): Invoice {
    return {
      id: r.id,
      workspaceId: r.workspace_id,
      number: r.number,
      amount: r.amount,
      currency: r.currency,
      status: r.status,
      provider: r.provider,
      description: r.description,
      periodStart: iso(r.period_start),
      periodEnd: iso(r.period_end),
      issuedAt: isoNN(r.issued_at),
      url: `${this.ctx.config.publicApiUrl}/api/v1/invoices/${r.id}/html?sig=${this.invoiceSignature(r.id)}`,
    };
  }

  /** Printable invoice; access with the signed link or as a workspace admin. */
  async invoiceHtml(id: string, sig: string | undefined, userId: string | null): Promise<string> {
    const r = await this.ctx.db.one<InvoiceRow>('SELECT * FROM invoices WHERE id = $1', [id]);
    if (!r) throw notFound('Invoice');
    const signed = !!sig && safeEqual(sig, this.invoiceSignature(id));
    if (!signed) {
      if (!userId) throw notFound('Invoice');
      await this.svc.workspaces.requireRole(r.workspace_id, userId, 'admin');
    }
    const issuer = this.ctx.config.invoiceIssuer;
    const money = new Intl.NumberFormat(r.currency === 'cny' ? 'zh-CN' : 'en-US', { style: 'currency', currency: r.currency.toUpperCase() }).format(r.amount / 100);
    const period = r.period_start && r.period_end ? `${r.period_start.toISOString().slice(0, 10)} – ${r.period_end.toISOString().slice(0, 10)}` : '';
    const providerName = { stripe: 'Card (Stripe)', wechatpay: 'WeChat Pay / 微信支付', alipay: 'Alipay / 支付宝' }[r.provider];
    const e = escapeHtml;
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Invoice ${e(r.number)}</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;color:#1f2329;max-width:760px;margin:40px auto;padding:0 24px}
h1{font-size:28px;margin:0}table{width:100%;border-collapse:collapse;margin-top:32px}th,td{text-align:left;padding:10px 8px;border-bottom:1px solid #e5e6eb}th{color:#646a73;font-weight:500;font-size:13px}
.right{text-align:right}.muted{color:#646a73;font-size:13px;white-space:pre-line}.row{display:flex;justify-content:space-between;gap:24px;margin-top:24px}.total{font-size:20px;font-weight:600}
.badge{display:inline-block;padding:2px 8px;border-radius:4px;background:#e8f8ee;color:#2ea121;font-size:12px}@media print{button{display:none}body{margin:0}}</style></head>
<body><div class="row"><div><h1>Invoice / 发票</h1><div class="muted">${e(r.number)}</div></div><div class="right"><strong>${e(issuer.name)}</strong><div class="muted">${e(issuer.details ?? '')}</div></div></div>
<div class="row"><div><div class="muted">Bill to / 付款方</div><div>${e(r.bill_to?.name ?? '')}</div><div class="muted">${e(r.bill_to?.email ?? '')}</div></div>
<div class="right"><div class="muted">Issued / 开具日期</div><div>${r.issued_at.toISOString().slice(0, 10)}</div><div class="muted" style="margin-top:8px">Status / 状态</div><span class="badge">${e(r.status.toUpperCase())}</span></div></div>
<table><thead><tr><th>Description / 项目</th><th>Period / 服务期</th><th class="right">Amount / 金额</th></tr></thead>
<tbody><tr><td>${e(r.description)}</td><td>${e(period)}</td><td class="right">${e(money)}</td></tr></tbody></table>
<div class="row"><div class="muted">Paid with / 支付方式: ${e(providerName)}</div><div class="total">${e(money)}</div></div>
<p class="muted" style="margin-top:48px">This receipt confirms payment for a Prototyle subscription. For a VAT invoice (增值税发票), contact billing support with this invoice number.</p>
<button onclick="window.print()">Print / 打印</button></body></html>`;
  }

  // ------------------------------------------------------------ subscription management

  private async requireManage(workspaceId: string, userId: string): Promise<SubscriptionRow | null> {
    await this.svc.workspaces.requireRole(workspaceId, userId, 'admin');
    if (this.ctx.config.selfHosted) throw badRequest('Billing is disabled on self-hosted servers.', 'self_hosted');
    return this.svc.entitlements.subscription(workspaceId);
  }

  async portal(workspaceId: string, userId: string, returnUrl: string): Promise<{ url: string }> {
    const sub = await this.requireManage(workspaceId, userId);
    if (!sub?.provider_customer_id) throw badRequest('This workspace has no card billing account.', 'no_customer');
    const url = this.svc.redirects.isAllowedRedirect(returnUrl) ? returnUrl : `${this.ctx.config.publicAppUrl}/#/workspaces/${workspaceId}/billing`;
    const s = await this.stripe.billingPortal.sessions.create({ customer: sub.provider_customer_id, return_url: url });
    return { url: s.url };
  }

  async cancel(workspaceId: string, userId: string, atPeriodEnd: boolean, meta: ReqMeta): Promise<BillingOverview> {
    const sub = await this.requireManage(workspaceId, userId);
    if (!sub || sub.plan === 'free' || sub.status === 'canceled' || sub.status === 'expired') throw badRequest('There is no active subscription.', 'no_subscription');
    if (sub.provider === 'stripe' && sub.provider_subscription_id) {
      if (atPeriodEnd) {
        const s = await this.stripe.subscriptions.update(sub.provider_subscription_id, { cancel_at_period_end: true });
        await this.syncStripeSubscription(s, workspaceId);
      } else {
        const s = await this.stripe.subscriptions.cancel(sub.provider_subscription_id);
        await this.syncStripeSubscription(s, workspaceId, true);
      }
    } else if (atPeriodEnd) {
      await this.ctx.db.exec('UPDATE subscriptions SET cancel_at_period_end = true, auto_renew = false, updated_at = now() WHERE workspace_id = $1', [workspaceId]);
    } else {
      await this.ctx.db.exec(`UPDATE subscriptions SET status = 'canceled', plan = 'free', current_period_end = now(), cancel_at_period_end = false, updated_at = now() WHERE workspace_id = $1`, [workspaceId]);
    }
    await this.svc.audit.log({ workspaceId, actorId: userId, action: 'billing.cancel', targetType: 'subscription', targetId: workspaceId, metadata: { atPeriodEnd, provider: sub.provider }, meta });
    return this.buildOverview(workspaceId);
  }

  async resume(workspaceId: string, userId: string, meta: ReqMeta): Promise<BillingOverview> {
    const sub = await this.requireManage(workspaceId, userId);
    if (!sub?.cancel_at_period_end) throw badRequest('The subscription is not scheduled to end.', 'not_canceling');
    if (sub.provider === 'stripe' && sub.provider_subscription_id) {
      const s = await this.stripe.subscriptions.update(sub.provider_subscription_id, { cancel_at_period_end: false });
      await this.syncStripeSubscription(s, workspaceId);
    } else {
      await this.ctx.db.exec('UPDATE subscriptions SET cancel_at_period_end = false, updated_at = now() WHERE workspace_id = $1', [workspaceId]);
    }
    await this.svc.audit.log({ workspaceId, actorId: userId, action: 'billing.resume', targetType: 'subscription', targetId: workspaceId, meta });
    return this.buildOverview(workspaceId);
  }

  async changeSeats(workspaceId: string, userId: string, seats: number, meta: ReqMeta): Promise<BillingOverview> {
    const sub = await this.requireManage(workspaceId, userId);
    const plan = sub ? this.svc.entitlements.effectivePlan(sub) : 'free';
    if (!sub || plan === 'free') throw new HttpError(402, 'payment_required', 'Choose a plan first.', { checkout: true });
    if (!PLANS[plan].perSeat) throw badRequest(`The ${PLANS[plan].name} plan is not billed per seat.`, 'not_per_seat');
    const n = Math.floor(seats);
    if (!Number.isFinite(n) || n < PLANS[plan].minSeats) throw badRequest(`The ${PLANS[plan].name} plan needs at least ${PLANS[plan].minSeats} seats.`, 'min_seats');
    const used = await this.svc.workspaces.seatsUsed(workspaceId);
    if (n < used) throw badRequest(`${used} seats are in use. Remove members or change roles first.`, 'seats_below_usage', { used });
    if (sub.provider === 'stripe' && sub.provider_subscription_id) {
      const current = await this.stripe.subscriptions.retrieve(sub.provider_subscription_id);
      const item = current.items.data[0];
      if (!item) throw new HttpError(502, 'payment_provider_error', 'Subscription has no items.');
      const s = await this.stripe.subscriptions.update(sub.provider_subscription_id, { items: [{ id: item.id, quantity: n }], proration_behavior: 'create_prorations' });
      await this.syncStripeSubscription(s, workspaceId);
    } else if (n > sub.seats) {
      // Prepaid plans charge the prorated difference through a new order.
      throw new HttpError(402, 'payment_required', 'Pay for the additional seats to continue.', {
        checkout: { plan, interval: sub.interval, currency: sub.currency, seats: n, provider: sub.provider },
        amount: this.quotePrepaid(sub, true, plan as 'pro' | 'team', sub.interval ?? 'year', n).amount,
      });
    } else {
      await this.ctx.db.exec('UPDATE subscriptions SET seats = $2, updated_at = now() WHERE workspace_id = $1', [workspaceId, n]);
    }
    await this.svc.audit.log({ workspaceId, actorId: userId, action: 'billing.seats', targetType: 'subscription', targetId: workspaceId, metadata: { from: sub.seats, to: n }, meta });
    return this.buildOverview(workspaceId);
  }

  async changePlan(workspaceId: string, userId: string, plan: PlanId, meta: ReqMeta): Promise<BillingOverview> {
    const sub = await this.requireManage(workspaceId, userId);
    if (!PLANS[plan]) throw badRequest('Unknown plan.');
    if (plan === 'enterprise') throw badRequest('Contact sales for the Enterprise plan.', 'contact_sales');
    const current = sub ? this.svc.entitlements.effectivePlan(sub) : 'free';
    if (plan === current) return this.buildOverview(workspaceId);
    if (plan === 'free') return this.cancel(workspaceId, userId, true, meta);
    const ws = (await this.svc.workspaces.row(workspaceId))!;
    if (plan === 'team' && ws.kind !== 'team') throw badRequest('The Team plan is for team workspaces.', 'team_workspace_required');
    if (!sub || current === 'free' || sub.provider !== 'stripe' || !sub.provider_subscription_id) {
      throw new HttpError(402, 'payment_required', 'Complete a checkout to switch plans.', { checkout: { plan, interval: sub?.interval ?? 'year', currency: sub?.currency ?? 'usd' } });
    }
    const s0 = await this.stripe.subscriptions.retrieve(sub.provider_subscription_id);
    const item = s0.items.data[0];
    if (!item) throw new HttpError(502, 'payment_provider_error', 'Subscription has no items.');
    const interval = item.price.recurring?.interval === 'year' ? 'year' : 'month';
    const currency: Currency = s0.currency === 'cny' ? 'cny' : 'usd';
    const seats = PLANS[plan].perSeat ? Math.max(PLANS[plan].minSeats, item.quantity ?? 1, await this.svc.workspaces.seatsUsed(workspaceId)) : 1;
    const priceId = await this.ensureStripePrice(plan as 'pro' | 'team', interval, currency);
    const s = await this.stripe.subscriptions.update(sub.provider_subscription_id, {
      items: [{ id: item.id, price: priceId, quantity: seats }],
      proration_behavior: 'create_prorations',
      metadata: { workspaceId, plan },
      cancel_at_period_end: false,
    });
    await this.syncStripeSubscription(s, workspaceId);
    await this.svc.audit.log({ workspaceId, actorId: userId, action: 'billing.plan_change', targetType: 'subscription', targetId: workspaceId, metadata: { from: current, to: plan }, meta });
    return this.buildOverview(workspaceId);
  }

  /** Price id for a plan: configured STRIPE_PRICE_* or a price created from plans.ts. */
  private async ensureStripePrice(plan: 'pro' | 'team', interval: BillingInterval, currency: Currency): Promise<string> {
    const configured = this.ctx.config.stripe?.prices[this.stripePriceKey(plan, interval, currency)];
    if (configured) return configured;
    const lookupKey = `prototyle_${plan}_${interval}_${currency}_${PLANS[plan].prices![currency][interval]}`;
    const found = await this.stripe.prices.list({ lookup_keys: [lookupKey], limit: 1 });
    if (found.data[0]) return found.data[0].id;
    const created = await this.stripe.prices.create({
      currency,
      unit_amount: PLANS[plan].prices![currency][interval],
      recurring: { interval },
      lookup_key: lookupKey,
      metadata: { plan },
      product_data: { name: `Prototyle ${PLANS[plan].name}`, metadata: { plan } },
    });
    return created.id;
  }

  // ------------------------------------------------------------ jobs

  /** Expire prepaid plans, send reminders 7 and 1 days ahead, and expire stale orders. */
  async runExpiryJob(): Promise<{ expired: number; reminded: number }> {
    const now = this.ctx.now();
    await this.ctx.db.exec(`UPDATE orders SET status = 'expired' WHERE status = 'pending' AND expires_at < $1`, [now]);
    const expired = await this.ctx.db.query<{ workspace_id: string; plan: PlanId }>(
      `UPDATE subscriptions SET status = 'expired', updated_at = now() WHERE status IN ('active','trialing') AND provider IN ('wechatpay','alipay') AND current_period_end < $1 RETURNING workspace_id, plan`,
      [now],
    );
    for (const e of expired) {
      await this.svc.audit.log({ workspaceId: e.workspace_id, actorId: null, action: 'billing.expired', targetType: 'subscription', targetId: e.workspace_id, metadata: { plan: e.plan } });
    }
    let reminded = 0;
    for (const days of [7, 1]) {
      const due = await this.ctx.db.query<{ workspace_id: string; plan: PlanId; current_period_end: Date }>(
        `UPDATE subscriptions SET reminded_days = $2 WHERE status = 'active' AND provider IN ('wechatpay','alipay')
           AND current_period_end > $1 AND current_period_end <= $1 + make_interval(days => $2)
           AND (reminded_days IS NULL OR reminded_days > $2)
         RETURNING workspace_id, plan, current_period_end`,
        [now, days],
      );
      for (const d of due) {
        reminded++;
        const left = Math.max(1, Math.ceil((d.current_period_end.getTime() - now.getTime()) / DAY));
        void this.svc.notifications.emit({
          event: 'billing.expiring',
          workspaceId: d.workspace_id,
          title: `Your ${PLANS[d.plan].name} plan ends in ${left} day${left === 1 ? '' : 's'} / 套餐将在 ${left} 天后到期`,
          body: `Renew before ${d.current_period_end.toISOString().slice(0, 10)} to keep your features. WeChat Pay and Alipay plans do not renew automatically.`,
          link: `${this.ctx.config.publicAppUrl}/#/workspaces/${d.workspace_id}/billing`,
        });
      }
    }
    return { expired: expired.length, reminded };
  }

  // ------------------------------------------------------------ enterprise leads

  async createLead(req: EnterpriseLeadRequest, userId: string | null, meta: ReqMeta): Promise<void> {
    const id = newId();
    await this.ctx.db.exec(`INSERT INTO enterprise_leads (id, name, email, company, seats, phone, message, needs, user_id, ip) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [
      id,
      req.name,
      req.email.toLowerCase(),
      req.company,
      req.seats,
      req.phone ?? null,
      req.message ?? null,
      req.needs ?? [],
      userId,
      meta.ip,
    ]);
    const to = this.ctx.config.mail.sales;
    if (to) {
      const mail = mailLayout({
        title: `Enterprise lead: ${req.company} (${req.seats} seats)`,
        lines: [`Name: ${req.name}`, `Email: ${req.email}`, `Phone: ${req.phone ?? '-'}`, `Company: ${req.company}`, `Seats: ${req.seats}`, `Needs: ${(req.needs ?? []).join(', ') || '-'}`, `Message: ${req.message ?? '-'}`],
      });
      await this.svc.mail.send({ to, subject: `[Prototyle] Enterprise lead – ${req.company}`, replyTo: req.email, ...mail });
    } else {
      this.ctx.log.info({ leadId: id, company: req.company }, 'enterprise lead stored (MAIL_SALES not set)');
    }
  }

  /** For tests and admin tools: subscription row without the access check. */
  async forceSubscription(workspaceId: string, patch: Partial<Pick<SubscriptionRow, 'plan' | 'seats' | 'status' | 'provider' | 'interval' | 'currency'>> & { periodEnd?: Date | null; periodStart?: Date | null }): Promise<void> {
    await this.ctx.db.exec(`INSERT INTO subscriptions (workspace_id) VALUES ($1) ON CONFLICT DO NOTHING`, [workspaceId]);
    await this.ctx.db.exec(
      `UPDATE subscriptions SET plan = COALESCE($2, plan), seats = COALESCE($3, seats), status = COALESCE($4, status), provider = COALESCE($5, provider), interval = COALESCE($6, interval), currency = COALESCE($7, currency),
         current_period_end = CASE WHEN $9 THEN $8 ELSE current_period_end END, current_period_start = CASE WHEN $11 THEN $10 ELSE current_period_start END, updated_at = now() WHERE workspace_id = $1`,
      [workspaceId, patch.plan ?? null, patch.seats ?? null, patch.status ?? null, patch.provider ?? null, patch.interval ?? null, patch.currency ?? null, patch.periodEnd ?? null, patch.periodEnd !== undefined, patch.periodStart ?? null, patch.periodStart !== undefined],
    );
  }
}
