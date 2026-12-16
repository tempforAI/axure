import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import clsx from 'clsx';
import QRCode from 'qrcode';
import { CheckCircle2, CreditCard, ExternalLink as ExternalIcon, QrCode, Receipt, XCircle } from 'lucide-react';
import {
  PLANS,
  formatPrice,
  planHas,
  priceFor,
  yearlySavingPercent,
  type BillingInterval,
  type BillingOverview,
  type CheckoutResponse,
  type Currency,
  type OrderStatus,
  type PaymentProvider,
  type PlanId,
  type SubscriptionStatus,
} from '@prototyle/api';
import { ConfirmDialog, Modal } from '../../components/Modal';
import { Badge, ExternalLink, Field, PageLoading, Progress, Spinner } from '../../components/ui';
import { appUrl, config } from '../../config';
import { useT } from '../../i18n';
import { reportError } from '../../lib/errors';
import { formatDate, formatMb } from '../../lib/format';
import { clearReturnParams, readReturnParam } from '../../lib/params';
import { defaultCurrency, featureLabel, limitText, planName } from '../../lib/plans';
import { useAuth, useWorkspace } from '../../store/auth';
import { toast } from '../../store/ui';
import { LoadError, Section, SettingsPage, useCanManage, useLoad } from './common';

type PaidPlan = 'pro' | 'team';

interface CheckoutIntent {
  plan: PaidPlan;
  interval: BillingInterval;
  currency: Currency;
  seats: number;
}

function statusTone(s: SubscriptionStatus): 'green' | 'amber' | 'red' | 'neutral' | 'blue' {
  return s === 'active' ? 'green' : s === 'trialing' ? 'blue' : s === 'past_due' ? 'amber' : s === 'canceled' || s === 'expired' ? 'red' : 'neutral';
}

function statusLabel(s: SubscriptionStatus, t: (k: string) => string): string {
  return { active: t('Active'), trialing: t('Trial'), past_due: t('Past due'), canceled: t('Cancelled'), expired: t('Expired'), none: t('Free') }[s];
}

function invoiceStatusLabel(s: 'paid' | 'open' | 'void' | 'refunded', t: (k: string) => string): string {
  return { paid: t('Paid'), open: t('Open'), void: t('Void'), refunded: t('Refunded') }[s];
}

function providerLabel(p: PaymentProvider | null, t: (k: string) => string): string {
  return p === 'stripe' ? t('Card (Stripe)') : p === 'wechatpay' ? t('WeChat Pay') : p === 'alipay' ? t('Alipay') : '—';
}

/** Polls an order every 2 s while a QR code is shown. */
function QrPayModal({ checkout, onPaid, onClose }: { checkout: Extract<CheckoutResponse, { kind: 'qrcode' }>; provider: PaymentProvider; onPaid(): void; onClose(): void }) {
  const t = useT();
  const api = useAuth((s) => s.api)!;
  const [qr, setQr] = useState<string | null>(null);
  const [status, setStatus] = useState<OrderStatus['status']>('pending');
  const [left, setLeft] = useState(() => Math.max(0, Math.round((new Date(checkout.expiresAt).getTime() - Date.now()) / 1000)));
  const paidOnce = useRef(false);

  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(checkout.codeUrl, { width: 240, margin: 1, errorCorrectionLevel: 'M' })
      .then((url) => alive && setQr(url))
      .catch(() => alive && setQr(null));
    return () => {
      alive = false;
    };
  }, [checkout.codeUrl]);

  useEffect(() => {
    if (status !== 'pending') return;
    const tick = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    const poll = setInterval(async () => {
      try {
        const o = await api.orderStatus(checkout.orderId);
        if (o.status !== 'pending') setStatus(o.status);
      } catch {
        /* keep polling */
      }
    }, 2000);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [api, checkout.orderId, status]);

  useEffect(() => {
    if (left === 0 && status === 'pending') setStatus('expired');
  }, [left, status]);

  useEffect(() => {
    if (status === 'paid' && !paidOnce.current) {
      paidOnce.current = true;
      onPaid();
    }
  }, [status, onPaid]);

  const mm = String(Math.floor(left / 60)).padStart(2, '0');
  const ss = String(left % 60).padStart(2, '0');
  return (
    <Modal title={t('Scan to pay')} onClose={onClose} width={400}>
      <div className="pw-qr-pay">
        {status === 'paid' ? (
          <div className="pw-result">
            <CheckCircle2 size={44} className="pw-yes" />
            <h3>{t('Payment received')}</h3>
            <p className="pw-muted">{t('Your plan is now active. Thank you!')}</p>
            <button type="button" className="pw-btn pw-btn-primary" onClick={onClose}>
              {t('Done')}
            </button>
          </div>
        ) : status === 'pending' ? (
          <>
            <div className="pw-qr-amount">{formatPrice(checkout.amount, checkout.currency)}</div>
            <div className="pw-qr-box">{qr ? <img src={qr} alt={t('Payment QR code')} width={240} height={240} /> : <Spinner />}</div>
            <p className="pw-muted">{t('Open the app on your phone and scan the code to pay.')}</p>
            <div className="pw-qr-timer" aria-live="polite">
              <Spinner size={14} /> {t('Waiting for payment… {time}', { time: `${mm}:${ss}` })}
            </div>
          </>
        ) : (
          <div className="pw-result">
            <XCircle size={44} className="pw-no-red" />
            <h3>{status === 'expired' ? t('The QR code has expired') : t('Payment was not completed')}</h3>
            <button type="button" className="pw-btn" onClick={onClose}>
              {t('Close')}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}

function CheckoutDialog({ intent, providers, onClose, onQr }: { intent: CheckoutIntent; providers: PaymentProvider[]; onClose(): void; onQr(r: Extract<CheckoutResponse, { kind: 'qrcode' }>, p: PaymentProvider): void }) {
  const t = useT();
  const api = useAuth((s) => s.api)!;
  const ws = useWorkspace()!;
  const [interval, setInterval_] = useState(intent.interval);
  const [currency, setCurrency] = useState(intent.currency);
  const [seats, setSeats] = useState(Math.max(PLANS[intent.plan].minSeats, intent.seats, intent.plan === 'team' ? ws.seatsUsed : 1));
  const usable = providers.filter((p) => p === 'stripe' || currency === 'cny');
  const [provider, setProvider] = useState<PaymentProvider | null>(usable[0] ?? null);
  const [alipayMode, setAlipayMode] = useState<'qrcode' | 'page'>('qrcode');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (provider && !usable.includes(provider)) setProvider(usable[0] ?? null);
  }, [currency]); // eslint-disable-line react-hooks/exhaustive-deps
  const plan = PLANS[intent.plan];
  const total = priceFor(intent.plan, interval, currency, seats) ?? 0;

  const pay = async () => {
    if (!provider) return;
    setBusy(true);
    try {
      const r = await api.checkout(ws.id, {
        plan: intent.plan,
        interval,
        currency,
        seats: plan.perSeat ? seats : undefined,
        provider,
        returnUrl: appUrl('/settings/billing'),
        mode: provider === 'wechatpay' ? 'native' : provider === 'alipay' ? alipayMode : undefined,
      });
      if (r.kind === 'redirect') {
        window.location.href = r.url;
        return;
      }
      onQr(r, provider);
    } catch (e) {
      reportError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={t('Upgrade to {plan}', { plan: planName(intent.plan) })} onClose={onClose} width={520}>
      <div className="pw-form">
        <div className="pw-row pw-wrap">
          <div className="pw-seg" role="group" aria-label={t('Billing interval')}>
            {(['month', 'year'] as BillingInterval[]).map((i) => (
              <button key={i} type="button" className={clsx(interval === i && 'pw-on')} onClick={() => setInterval_(i)}>
                {i === 'month' ? t('Monthly') : t('Yearly')}
                {i === 'year' && yearlySavingPercent(intent.plan, currency) > 0 && <span className="pw-save">-{yearlySavingPercent(intent.plan, currency)}%</span>}
              </button>
            ))}
          </div>
          <div className="pw-seg" role="group" aria-label={t('Currency')}>
            {(['cny', 'usd'] as Currency[]).map((c) => (
              <button key={c} type="button" className={clsx(currency === c && 'pw-on')} onClick={() => setCurrency(c)}>
                {c.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
        {plan.perSeat && (
          <Field label={t('Seats')} htmlFor="co-seats" hint={t('Minimum {n} seats; currently {used} members.', { n: plan.minSeats, used: ws.seatsUsed })}>
            <input id="co-seats" className="pw-input pw-input-num" type="number" min={Math.max(plan.minSeats, ws.seatsUsed)} max={10000} value={seats} onChange={(e) => setSeats(Math.max(plan.minSeats, Math.floor(Number(e.target.value) || plan.minSeats)))} />
          </Field>
        )}
        <Field label={t('Payment method')}>
          {usable.length === 0 ? (
            <div className="pw-alert pw-alert-error">{currency === 'usd' && providers.length ? t('WeChat Pay and Alipay only accept CNY. Switch the currency to CNY.') : t('Online payment is not configured on this server. Contact sales to purchase.')}</div>
          ) : (
            <div className="pw-pay-methods">
              {usable.map((p) => (
                <button key={p} type="button" className={clsx('pw-pay-method', provider === p && 'pw-on')} aria-pressed={provider === p} onClick={() => setProvider(p)}>
                  {p === 'stripe' ? <CreditCard size={18} /> : <QrCode size={18} />}
                  {providerLabel(p, t)}
                </button>
              ))}
            </div>
          )}
        </Field>
        {provider === 'alipay' && (
          <div className="pw-seg">
            <button type="button" className={clsx(alipayMode === 'qrcode' && 'pw-on')} onClick={() => setAlipayMode('qrcode')}>
              {t('Scan QR code')}
            </button>
            <button type="button" className={clsx(alipayMode === 'page' && 'pw-on')} onClick={() => setAlipayMode('page')}>
              {t('Pay on Alipay website')}
            </button>
          </div>
        )}
        {(provider === 'wechatpay' || provider === 'alipay') && <p className="pw-muted pw-small">{t('WeChat Pay and Alipay plans are prepaid for the selected period and do not renew automatically.')}</p>}
        <div className="pw-checkout-total">
          <span>{t('Total due today')}</span>
          <b data-testid="checkout-total">{formatPrice(total, currency)}</b>
          <small>{interval === 'year' ? t('billed yearly') : t('billed monthly')}</small>
        </div>
        <div className="pw-row pw-end">
          <button type="button" className="pw-btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button type="button" className="pw-btn pw-btn-primary" onClick={() => void pay()} disabled={busy || !provider}>
            {busy && <Spinner size={15} />} {provider === 'stripe' ? t('Continue to payment') : t('Pay {amount}', { amount: formatPrice(total, currency) })}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function SeatsDialog({ overview, onDone, onClose }: { overview: BillingOverview; onDone(o: BillingOverview): void; onClose(): void }) {
  const t = useT();
  const api = useAuth((s) => s.api)!;
  const ws = useWorkspace()!;
  const sub = overview.subscription;
  const [seats, setSeats] = useState(sub.seats);
  const [busy, setBusy] = useState(false);
  const min = Math.max(PLANS.team.minSeats, overview.usage.members);
  const unit = sub.currency && sub.interval ? PLANS.team.prices![sub.currency][sub.interval] : 0;
  return (
    <Modal
      title={t('Change seats')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="pw-btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button
            type="button"
            className="pw-btn pw-btn-primary"
            disabled={busy || seats === sub.seats || seats < min}
            onClick={async () => {
              setBusy(true);
              try {
                onDone(await api.changeSeats(ws.id, seats));
                toast(t('Seats updated.'), 'success');
                onClose();
              } catch (e) {
                reportError(e);
              } finally {
                setBusy(false);
              }
            }}
          >
            {t('Update seats')}
          </button>
        </>
      }
    >
      <Field label={t('Seats')} htmlFor="seats-n" hint={t('At least {n} (current members).', { n: min })}>
        <input id="seats-n" className="pw-input pw-input-num" type="number" min={min} value={seats} onChange={(e) => setSeats(Math.floor(Number(e.target.value) || min))} />
      </Field>
      {sub.currency && sub.interval && (
        <p className="pw-muted">
          {t('New total: {price} per {interval}. Changes are prorated.', { price: formatPrice(unit * seats, sub.currency), interval: sub.interval === 'year' ? t('year') : t('month') })}
        </p>
      )}
      {sub.provider !== 'stripe' && <p className="pw-muted pw-small">{t('For prepaid plans, added seats are charged for the rest of the current period.')}</p>}
    </Modal>
  );
}

export function BillingSettings() {
  const t = useT();
  const api = useAuth((s) => s.api)!;
  const reloadWorkspaces = useAuth((s) => s.reloadWorkspaces);
  const ws = useWorkspace()!;
  const canManage = useCanManage('admin');
  const [params, setParams] = useSearchParams();
  const overview = useLoad(() => api.billing(ws.id), [api, ws.id]);
  const [interval, setInterval_] = useState<BillingInterval>((params.get('interval') as BillingInterval) === 'month' ? 'month' : 'year');
  const [currency, setCurrency] = useState<Currency>(params.get('currency') === 'usd' ? 'usd' : params.get('currency') === 'cny' ? 'cny' : defaultCurrency());
  const [intent, setIntent] = useState<CheckoutIntent | null>(null);
  const [qr, setQr] = useState<{ r: Extract<CheckoutResponse, { kind: 'qrcode' }>; p: PaymentProvider } | null>(null);
  const [confirm, setConfirm] = useState<null | { kind: 'cancel' } | { kind: 'change'; plan: PlanId }>(null);
  const [seatsOpen, setSeatsOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const afterPaid = useCallback(async () => {
    toast(t('Payment received. Your plan is active.'), 'success');
    await Promise.all([overview.reload(), reloadWorkspaces()]);
  }, [overview, reloadWorkspaces, t]);

  // Returning from a redirect checkout (Stripe / Alipay page): ?checkout=success|canceled&order=…
  useEffect(() => {
    const outcome = readReturnParam('checkout', params);
    const order = readReturnParam('order', params);
    if (!outcome && !order) return;
    clearReturnParams();
    if (outcome === 'canceled') {
      toast(t('Checkout was cancelled.'), 'info');
      return;
    }
    if (order) {
      let tries = 0;
      const check = async () => {
        try {
          const o = await api.orderStatus(order);
          if (o.status === 'paid') return void afterPaid();
          if (o.status === 'pending' && tries++ < 10) return void setTimeout(check, 2000);
          if (o.status !== 'pending') toast(t('Payment was not completed'), 'error');
        } catch {
          /* ignore */
        }
      };
      void check();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Arriving from the pricing page: ?plan=pro&interval=year&currency=cny&seats=5
  useEffect(() => {
    const plan = params.get('plan');
    if (!overview.data || !canManage || (plan !== 'pro' && plan !== 'team')) return;
    const seats = Number(params.get('seats')) || PLANS[plan].minSeats;
    if (overview.data.subscription.plan !== plan || overview.data.subscription.status === 'expired' || overview.data.subscription.status === 'canceled') setIntent({ plan, interval, currency, seats });
    setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overview.data, canManage]);

  const data = overview.data;
  const sub = data?.subscription;
  const limits = PLANS[ws.plan].limits;
  const activePaid = !!sub && sub.plan !== 'free' && (sub.status === 'active' || sub.status === 'trialing' || sub.status === 'past_due');

  const choose = (plan: PlanId) => {
    if (!data || !sub) return;
    if (plan === 'enterprise') return;
    if (plan === 'free') return setConfirm({ kind: 'cancel' });
    // An auto-renewing Stripe subscription switches plans in place; everything else goes through checkout.
    if (activePaid && sub.provider === 'stripe' && sub.autoRenew) return setConfirm({ kind: 'change', plan });
    setIntent({ plan, interval, currency, seats: plan === 'team' ? Math.max(PLANS.team.minSeats, data.usage.members) : 1 });
  };

  const usageRows = useMemo(
    () =>
      data
        ? [
            { label: t('Cloud projects'), used: data.usage.projects, max: limits.cloudProjects, text: `${data.usage.projects} / ${limitText(limits.cloudProjects)}` },
            { label: t('Storage'), used: data.usage.storageMb, max: limits.storageMb, text: `${formatMb(data.usage.storageMb)} / ${formatMb(limits.storageMb)}` },
            { label: t('Published prototypes'), used: data.usage.shares, max: limits.shares, text: `${data.usage.shares} / ${limitText(limits.shares)}` },
            ...(ws.kind === 'team' ? [{ label: t('Seats'), used: data.usage.members, max: ws.seats, text: `${data.usage.members} / ${ws.seats}` }] : []),
          ]
        : [],
    [data, limits, ws, t],
  );

  if (overview.loading && !data) return <SettingsPage title={t('Plan & billing')}><PageLoading /></SettingsPage>;

  return (
    <SettingsPage title={t('Plan & billing')} description={t('Subscription, usage and invoices for {name}.', { name: ws.kind === 'personal' ? t('your personal workspace') : ws.name })}>
      {overview.error && <LoadError error={overview.error} onRetry={() => void overview.reload()} />}
      {!canManage && <div className="pw-alert">{t('Only workspace owners and admins can change the plan.')}</div>}
      {data && sub && (
        <>
          <Section title={t('Current plan')}>
            <div className="pw-current-plan">
              <div>
                <div className="pw-current-plan-name">
                  {planName(sub.plan)} <Badge tone={statusTone(sub.status)}>{statusLabel(sub.status, t)}</Badge>
                </div>
                <div className="pw-muted pw-small">
                  {sub.plan === 'free'
                    ? t('Free forever. Upgrade any time.')
                    : [
                        sub.interval && sub.currency ? `${formatPrice(priceFor(sub.plan, sub.interval, sub.currency, sub.seats) ?? 0, sub.currency)} / ${sub.interval === 'year' ? t('year') : t('month')}` : null,
                        PLANS[sub.plan].perSeat ? t('{n} seats', { n: sub.seats }) : null,
                        providerLabel(sub.provider, t),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                </div>
                {sub.currentPeriodEnd && sub.plan !== 'free' && (
                  <div className="pw-small">
                    {sub.cancelAtPeriodEnd ? t('Ends on {date}. You keep all features until then.', { date: formatDate(sub.currentPeriodEnd) }) : sub.autoRenew ? t('Renews on {date}.', { date: formatDate(sub.currentPeriodEnd) }) : t('Paid through {date}. Renew before then to keep your plan.', { date: formatDate(sub.currentPeriodEnd) })}
                  </div>
                )}
                {sub.status === 'past_due' && <div className="pw-alert pw-alert-error">{t('Your last payment failed. Update your payment method to avoid losing access.')}</div>}
              </div>
              {canManage && (
                <div className="pw-row pw-wrap">
                  {sub.provider === 'stripe' && sub.plan !== 'free' && (
                    <button
                      type="button"
                      className="pw-btn"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const { url } = await api.billingPortal(ws.id, appUrl('/settings/billing'));
                          window.location.href = url;
                        } catch (e) {
                          reportError(e);
                          setBusy(false);
                        }
                      }}
                    >
                      <ExternalIcon size={15} /> {t('Manage payment method')}
                    </button>
                  )}
                  {sub.plan === 'team' && activePaid && (
                    <button type="button" className="pw-btn" onClick={() => setSeatsOpen(true)}>
                      {t('Change seats')}
                    </button>
                  )}
                  {activePaid && !sub.autoRenew && sub.plan !== 'enterprise' && (
                    <button type="button" className="pw-btn pw-btn-primary" onClick={() => setIntent({ plan: sub.plan as PaidPlan, interval: sub.interval ?? 'year', currency: sub.currency ?? currency, seats: sub.seats })}>
                      {t('Renew')}
                    </button>
                  )}
                  {sub.cancelAtPeriodEnd ? (
                    <button
                      type="button"
                      className="pw-btn pw-btn-primary"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          overview.setData(await api.resumeSubscription(ws.id));
                          toast(t('Your subscription will continue.'), 'success');
                        } catch (e) {
                          reportError(e);
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      {t('Resume subscription')}
                    </button>
                  ) : (
                    activePaid &&
                    sub.autoRenew && (
                      <button type="button" className="pw-btn" onClick={() => setConfirm({ kind: 'cancel' })}>
                        {t('Cancel subscription')}
                      </button>
                    )
                  )}
                </div>
              )}
            </div>
          </Section>

          <Section title={t('Usage')}>
            <div className="pw-usage">
              {usageRows.map((u) => (
                <div key={u.label} className="pw-usage-row">
                  <div className="pw-usage-label">
                    <span>{u.label}</span>
                    <span className="pw-muted">{u.text}</span>
                  </div>
                  <Progress value={u.used} max={u.max} label={u.label} />
                </div>
              ))}
            </div>
          </Section>

          {canManage && (
            <Section
              title={t('Change plan')}
              actions={
                <div className="pw-row pw-wrap">
                  <div className="pw-seg pw-seg-sm">
                    <button type="button" className={clsx(interval === 'month' && 'pw-on')} onClick={() => setInterval_('month')}>
                      {t('Monthly')}
                    </button>
                    <button type="button" className={clsx(interval === 'year' && 'pw-on')} onClick={() => setInterval_('year')}>
                      {t('Yearly')}
                    </button>
                  </div>
                  <div className="pw-seg pw-seg-sm">
                    <button type="button" className={clsx(currency === 'cny' && 'pw-on')} onClick={() => setCurrency('cny')}>
                      CNY
                    </button>
                    <button type="button" className={clsx(currency === 'usd' && 'pw-on')} onClick={() => setCurrency('usd')}>
                      USD
                    </button>
                  </div>
                </div>
              }
            >
              <div className="pw-plan-cards">
                {(['free', 'pro', 'team', 'enterprise'] as PlanId[]).map((p) => {
                    const plan = PLANS[p];
                    const current = sub.plan === p && (activePaid || p === 'free');
                    const unit = plan.prices ? plan.prices[currency][interval] : null;
                    const teamOnly = p === 'team' && ws.kind === 'personal';
                    return (
                      <div key={p} className={clsx('pw-plan-card', current && 'pw-current')}>
                        <b>{planName(p)}</b>
                        <div className="pw-plan-card-price">
                          {unit === null ? t('Custom') : unit === 0 ? formatPrice(0, currency) : formatPrice(unit, currency)}
                          {unit ? <small> / {plan.perSeat ? t('seat') + ' / ' : ''}{interval === 'year' ? t('year') : t('month')}</small> : null}
                        </div>
                        <ul>
                          {plan.features.filter((f) => p === 'free' || !planHas(p === 'pro' ? 'free' : p === 'team' ? 'pro' : 'team', f)).slice(0, 4).map((f) => (
                            <li key={f}>{featureLabel(f)}</li>
                          ))}
                        </ul>
                        {current ? (
                          <span className="pw-badge pw-badge-blue">{t('Current plan')}</span>
                        ) : p === 'enterprise' ? (
                          <Link to="/pricing#contact" className="pw-btn pw-btn-sm">
                            {t('Contact sales')}
                          </Link>
                        ) : teamOnly ? (
                          <span className="pw-muted pw-small">{t('Create a team workspace to use Team.')}</span>
                        ) : p === 'free' ? (
                          activePaid && sub.autoRenew && !sub.cancelAtPeriodEnd ? (
                            <button type="button" className="pw-btn pw-btn-sm" onClick={() => choose('free')}>
                              {t('Downgrade')}
                            </button>
                          ) : null
                        ) : (
                          <button type="button" className="pw-btn pw-btn-sm pw-btn-primary" onClick={() => choose(p)}>
                            {sub.plan === 'free' || !activePaid ? t('Upgrade') : t('Switch')}
                          </button>
                        )}
                      </div>
                    );
                  })}
              </div>
            </Section>
          )}

          <Section title={t('Invoices')}>
            {data.invoices.length === 0 ? (
              <p className="pw-muted">{t('No invoices yet.')}</p>
            ) : (
              <div className="pw-table-scroll">
                <table className="pw-table">
                  <thead>
                    <tr>
                      <th>{t('Invoice')}</th>
                      <th>{t('Date')}</th>
                      <th className="pw-hide-sm">{t('Description')}</th>
                      <th>{t('Amount')}</th>
                      <th>{t('Status')}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td>{inv.number}</td>
                        <td>{formatDate(inv.issuedAt)}</td>
                        <td className="pw-hide-sm">{inv.description}</td>
                        <td>{formatPrice(inv.amount, inv.currency)}</td>
                        <td>
                          <Badge tone={inv.status === 'paid' ? 'green' : inv.status === 'open' ? 'amber' : 'neutral'}>{invoiceStatusLabel(inv.status, t)}</Badge>
                        </td>
                        <td className="pw-right">
                          <ExternalLink href={inv.url ?? `${config.apiUrl}/api/v1/invoices/${encodeURIComponent(inv.id)}/html`} className="pw-btn pw-btn-sm">
                            <Receipt size={14} /> {t('View')}
                          </ExternalLink>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
        </>
      )}

      {intent && data && (
        <CheckoutDialog
          intent={intent}
          providers={data.providers}
          onClose={() => setIntent(null)}
          onQr={(r, p) => {
            setIntent(null);
            setQr({ r, p });
          }}
        />
      )}
      {qr && <QrPayModal checkout={qr.r} provider={qr.p} onPaid={() => void afterPaid()} onClose={() => setQr(null)} />}
      {seatsOpen && data && <SeatsDialog overview={data} onDone={(o) => overview.setData(o)} onClose={() => setSeatsOpen(false)} />}
      {confirm?.kind === 'cancel' && sub && (
        <ConfirmDialog
          title={t('Cancel subscription?')}
          message={t('Your plan stays active until {date}, then the workspace moves to Free. Projects are kept; those over the Free limit become read-only.', { date: formatDate(sub.currentPeriodEnd) })}
          confirmLabel={t('Cancel at period end')}
          danger
          busy={busy}
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            setBusy(true);
            try {
              overview.setData(await api.cancelSubscription(ws.id, true));
              toast(t('Your subscription will end at the end of the period.'), 'success');
            } catch (e) {
              reportError(e);
            } finally {
              setBusy(false);
              setConfirm(null);
            }
          }}
        />
      )}
      {confirm?.kind === 'change' && sub && (
        <ConfirmDialog
          title={t('Switch to {plan}?', { plan: planName(confirm.plan) })}
          message={t('Your subscription changes right away and the price difference is prorated on your next invoice.')}
          confirmLabel={t('Switch plan')}
          busy={busy}
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            setBusy(true);
            try {
              overview.setData(await api.changePlan(ws.id, confirm.plan));
              await reloadWorkspaces();
              toast(t('Plan changed.'), 'success');
            } catch (e) {
              reportError(e);
            } finally {
              setBusy(false);
              setConfirm(null);
            }
          }}
        />
      )}
    </SettingsPage>
  );
}
