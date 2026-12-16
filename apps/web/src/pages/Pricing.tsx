import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import { Check, Minus, Send } from 'lucide-react';
import {
  PLAN_ORDER,
  PLANS,
  formatPrice,
  priceFor,
  yearlySavingPercent,
  type BillingInterval,
  type Currency,
  type EnterpriseLeadRequest,
  type PlanId,
} from '@prototyle/api';
import { MarketingLayout } from '../components/MarketingLayout';
import { Field } from '../components/ui';
import { getLocale, useT } from '../i18n';
import { reportError } from '../lib/errors';
import { FEATURE_ORDER, defaultCurrency, featureLabel, limitText, planName, planTagline } from '../lib/plans';
import { useAuth } from '../store/auth';
import { toast } from '../store/ui';

export interface PriceDisplay {
  /** Total charged per interval, formatted. Null for sales-assisted plans. */
  total: string | null;
  /** Price per seat (team) / per account per interval, formatted. */
  unit: string | null;
  /** Equivalent monthly price when billed yearly. */
  perMonth: string | null;
}

/** Price shown on a plan card for the selected interval, currency and seats. */
export function priceDisplay(plan: PlanId, interval: BillingInterval, currency: Currency, seats: number): PriceDisplay {
  const total = priceFor(plan, interval, currency, seats);
  if (total === null) return { total: null, unit: null, perMonth: null };
  const unit = priceFor(plan, interval, currency, 1)!;
  const unitPerSeat = PLANS[plan].perSeat ? PLANS[plan].prices![currency][interval] : unit;
  return {
    total: formatPrice(total, currency),
    unit: formatPrice(unitPerSeat, currency),
    perMonth: interval === 'year' && total > 0 ? formatPrice(Math.round(unitPerSeat / 12), currency) : null,
  };
}

function maxSaving(currency: Currency): number {
  return Math.max(...PLAN_ORDER.map((p) => yearlySavingPercent(p, currency)));
}

function ContactSalesForm() {
  const t = useT();
  const api = useAuth((s) => s.api);
  const user = useAuth((s) => s.user);
  const [form, setForm] = useState<EnterpriseLeadRequest>({ name: user?.name ?? '', email: user?.email ?? '', company: '', seats: 50, phone: '', message: '', needs: ['sso'] });
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const needs: Array<{ id: NonNullable<EnterpriseLeadRequest['needs']>[number]; label: string }> = [
    { id: 'sso', label: t('Single sign-on') },
    { id: 'auditLog', label: t('Audit log') },
    { id: 'selfHost', label: t('Self-hosting') },
    { id: 'invoice', label: t('Invoice / purchase order') },
    { id: 'training', label: t('Training') },
    { id: 'other', label: t('Other') },
  ];
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!api) return;
    setBusy(true);
    try {
      await api.contactSales({ ...form, seats: Math.max(1, Number(form.seats) || 1), phone: form.phone || undefined, message: form.message || undefined });
      setSent(true);
      toast(t('Thanks! Our team will contact you shortly.'), 'success');
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  };
  if (sent) {
    return (
      <div className="pw-card pw-contact-done">
        <Check size={28} />
        <h3>{t('Thanks! Our team will contact you shortly.')}</h3>
      </div>
    );
  }
  return (
    <form className="pw-card pw-contact" onSubmit={submit}>
      <div className="pw-grid-2">
        <Field label={t('Name')} htmlFor="cs-name">
          <input id="cs-name" className="pw-input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label={t('Work email')} htmlFor="cs-email">
          <input id="cs-email" className="pw-input" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </Field>
        <Field label={t('Company')} htmlFor="cs-company">
          <input id="cs-company" className="pw-input" required value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} />
        </Field>
        <Field label={t('Seats')} htmlFor="cs-seats">
          <input id="cs-seats" className="pw-input" type="number" min={1} required value={form.seats} onChange={(e) => setForm({ ...form, seats: Number(e.target.value) })} />
        </Field>
        <Field label={t('Phone (optional)')} htmlFor="cs-phone">
          <input id="cs-phone" className="pw-input" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </Field>
      </div>
      <Field label={t('What do you need?')}>
        <div className="pw-chips">
          {needs.map((n) => {
            const on = form.needs?.includes(n.id) ?? false;
            return (
              <button
                key={n.id}
                type="button"
                className={clsx('pw-chip', on && 'pw-chip-on')}
                aria-pressed={on}
                onClick={() => setForm({ ...form, needs: on ? form.needs!.filter((x) => x !== n.id) : [...(form.needs ?? []), n.id] })}
              >
                {n.label}
              </button>
            );
          })}
        </div>
      </Field>
      <Field label={t('Message (optional)')} htmlFor="cs-msg">
        <textarea id="cs-msg" className="pw-input" rows={3} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />
      </Field>
      {!api && <p className="pw-muted">{t('Contact forms need a configured Prototyle server.')}</p>}
      <button type="submit" className="pw-btn pw-btn-primary" disabled={busy || !api}>
        <Send size={16} /> {t('Contact sales')}
      </button>
    </form>
  );
}

export function Pricing() {
  const t = useT();
  const loc = useLocation();
  const status = useAuth((s) => s.status);
  const [interval, setBillingInterval] = useState<BillingInterval>('year');
  const [currency, setCurrency] = useState<Currency>(defaultCurrency());
  const [seats, setSeats] = useState(PLANS.team.minSeats + 3);
  const locale = getLocale();
  useEffect(() => setCurrency(defaultCurrency()), [locale]);
  useEffect(() => {
    if (loc.hash) setTimeout(() => document.getElementById(loc.hash.slice(1))?.scrollIntoView({ behavior: 'smooth' }), 50);
    else window.scrollTo(0, 0);
  }, [loc.hash]);
  const saving = useMemo(() => maxSaving(currency), [currency]);

  const ctaFor = (id: PlanId) => {
    if (id === 'enterprise') return { to: '/pricing#contact', label: t('Contact sales') };
    if (id === 'free') return { to: status === 'signedOut' ? '/register' : '/app', label: status === 'signedIn' ? t('Open app') : t('Get started free') };
    const billing = `/settings/billing?plan=${id}&interval=${interval}&currency=${currency}${id === 'team' ? `&seats=${seats}` : ''}`;
    if (status === 'signedIn') return { to: billing, label: t('Upgrade to {plan}', { plan: planName(id) }) };
    return { to: `/register?redirect=${encodeURIComponent(billing)}`, label: id === 'team' ? t('Start with Team') : t('Get Pro') };
  };

  const faqs: Array<[string, string]> = [
    [t('Can I use Prototyle without an account?'), t('Yes. The web and desktop apps work offline and keep projects on your device. An account adds cloud projects, sharing, comments and collaboration.')],
    [t('How does yearly billing work?'), t('Yearly plans are paid once per year and cost about two months less than paying monthly.')],
    [t('Which payment methods do you accept?'), t('Cards via Stripe, plus WeChat Pay and Alipay for payments in CNY. Enterprise customers can pay by invoice.')],
    [t('Do WeChat Pay and Alipay plans renew automatically?'), t('No. They are prepaid for the period you choose; we remind you before the period ends so you can renew.')],
    [t('Can I change or cancel my plan?'), t('You can upgrade, add seats or cancel at any time in Settings → Billing. Cancelled plans stay active until the end of the paid period.')],
    [t('What happens to my projects if I downgrade?'), t('Nothing is deleted. Projects beyond the Free limit become read-only until you upgrade again or remove some.')],
    [t('Do you offer discounts for education and non-profits?'), t('Yes — contact sales with details about your organization.')],
  ];

  const check = (on: boolean) => (on ? <Check size={18} className="pw-yes" aria-label={t('Included')} /> : <Minus size={18} className="pw-no" aria-label={t('Not included')} />);

  return (
    <MarketingLayout>
      <section className="pw-pricing-hero">
        <div className="pw-container">
          <h1>{t('Simple pricing for every team')}</h1>
          <p className="pw-lead">{t('Start free. Upgrade for unlimited projects, team collaboration and enterprise controls.')}</p>
          <div className="pw-pricing-toggles">
            <div className="pw-seg" role="group" aria-label={t('Billing interval')}>
              <button type="button" className={clsx(interval === 'month' && 'pw-on')} aria-pressed={interval === 'month'} onClick={() => setBillingInterval('month')}>
                {t('Monthly')}
              </button>
              <button type="button" className={clsx(interval === 'year' && 'pw-on')} aria-pressed={interval === 'year'} onClick={() => setBillingInterval('year')}>
                {t('Yearly')} {saving > 0 && <span className="pw-save">{t('Save {n}%', { n: saving })}</span>}
              </button>
            </div>
            <div className="pw-seg" role="group" aria-label={t('Currency')}>
              <button type="button" className={clsx(currency === 'cny' && 'pw-on')} aria-pressed={currency === 'cny'} onClick={() => setCurrency('cny')}>
                CNY ¥
              </button>
              <button type="button" className={clsx(currency === 'usd' && 'pw-on')} aria-pressed={currency === 'usd'} onClick={() => setCurrency('usd')}>
                USD $
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="pw-container pw-plans">
        {PLAN_ORDER.map((id) => {
          const plan = PLANS[id];
          const price = priceDisplay(id, interval, currency, seats);
          const cta = ctaFor(id);
          return (
            <div key={id} className={clsx('pw-plan', id === 'team' && 'pw-plan-featured')} data-plan={id}>
              {id === 'team' && <span className="pw-plan-ribbon">{t('Most popular')}</span>}
              <h3>{planName(id)}</h3>
              <p className="pw-plan-tagline">{planTagline(plan)}</p>
              <div className="pw-plan-price">
                {price.total === null ? (
                  <span className="pw-plan-amount pw-plan-custom">{t('Custom')}</span>
                ) : (
                  <>
                    <span className="pw-plan-amount" data-testid={`price-${id}`}>
                      {plan.perSeat ? price.unit : price.total}
                    </span>
                    <span className="pw-plan-per">{plan.perSeat ? (interval === 'year' ? t('per seat / year') : t('per seat / month')) : interval === 'year' ? t('/ year') : t('/ month')}</span>
                  </>
                )}
              </div>
              {price.perMonth && <div className="pw-plan-sub">{t('≈ {price} per month', { price: price.perMonth })}</div>}
              {id === 'free' && <div className="pw-plan-sub">{t('Free forever')}</div>}
              {id === 'enterprise' && <div className="pw-plan-sub">{t('From {n} seats, annual contract', { n: plan.minSeats })}</div>}
              {id === 'team' && (
                <div className="pw-seats">
                  <label htmlFor="team-seats">{t('Seats')}</label>
                  <div className="pw-stepper">
                    <button type="button" aria-label={t('Fewer seats')} onClick={() => setSeats((s) => Math.max(plan.minSeats, s - 1))} disabled={seats <= plan.minSeats}>
                      −
                    </button>
                    <input
                      id="team-seats"
                      type="number"
                      min={plan.minSeats}
                      max={1000}
                      value={seats}
                      onChange={(e) => setSeats(Math.min(1000, Math.max(plan.minSeats, Math.floor(Number(e.target.value) || plan.minSeats))))}
                    />
                    <button type="button" aria-label={t('More seats')} onClick={() => setSeats((s) => Math.min(1000, s + 1))}>
                      +
                    </button>
                  </div>
                  <div className="pw-seats-total" data-testid="team-total">
                    {t('Total {price}', { price: price.total ?? '' })} {interval === 'year' ? t('/ year') : t('/ month')}
                  </div>
                </div>
              )}
              {cta.to.startsWith('/pricing#') ? (
                <a href="#/pricing#contact" className="pw-btn pw-btn-block" onClick={(e) => { e.preventDefault(); document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' }); }}>
                  {cta.label}
                </a>
              ) : (
                <Link to={cta.to} className={clsx('pw-btn pw-btn-block', id !== 'free' && 'pw-btn-primary')}>
                  {cta.label}
                </Link>
              )}
              <ul className="pw-plan-limits">
                <li>
                  <b>{limitText(plan.limits.cloudProjects)}</b> {t('cloud projects')}
                </li>
                <li>
                  <b>{limitText(plan.limits.storageMb, 'mb')}</b> {t('storage')}
                </li>
                <li>
                  <b>{limitText(plan.limits.shares)}</b> {t('published prototypes')}
                </li>
                <li>
                  <b>{limitText(plan.limits.versionHistoryDays, 'days')}</b> {t('version history')}
                </li>
              </ul>
              <ul className="pw-plan-features">
                {plan.features
                  .filter((f) => id === 'free' || !PLANS[PLAN_ORDER[PLAN_ORDER.indexOf(id) - 1]!].features.includes(f))
                  .map((f) => (
                    <li key={f}>
                      <Check size={15} /> {featureLabel(f)}
                    </li>
                  ))}
              </ul>
              {id !== 'free' && <div className="pw-plan-inherits">{t('Everything in {plan}, plus the above', { plan: planName(PLAN_ORDER[PLAN_ORDER.indexOf(id) - 1]!) })}</div>}
            </div>
          );
        })}
      </section>

      <section className="pw-container pw-compare-wrap">
        <h2>{t('Compare plans')}</h2>
        <div className="pw-table-scroll">
          <table className="pw-compare">
            <thead>
              <tr>
                <th />
                {PLAN_ORDER.map((id) => (
                  <th key={id}>{planName(id)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="pw-compare-group">
                <td colSpan={5}>{t('Limits')}</td>
              </tr>
              <tr>
                <td>{t('Cloud projects')}</td>
                {PLAN_ORDER.map((id) => (
                  <td key={id}>{limitText(PLANS[id].limits.cloudProjects)}</td>
                ))}
              </tr>
              <tr>
                <td>{t('Storage')}</td>
                {PLAN_ORDER.map((id) => (
                  <td key={id}>{limitText(PLANS[id].limits.storageMb, 'mb')}</td>
                ))}
              </tr>
              <tr>
                <td>{t('Published prototypes')}</td>
                {PLAN_ORDER.map((id) => (
                  <td key={id}>{limitText(PLANS[id].limits.shares)}</td>
                ))}
              </tr>
              <tr>
                <td>{t('Version history')}</td>
                {PLAN_ORDER.map((id) => (
                  <td key={id}>{limitText(PLANS[id].limits.versionHistoryDays, 'days')}</td>
                ))}
              </tr>
              <tr className="pw-compare-group">
                <td colSpan={5}>{t('Features')}</td>
              </tr>
              {FEATURE_ORDER.map((f) => (
                <tr key={f}>
                  <td>{featureLabel(f)}</td>
                  {PLAN_ORDER.map((id) => (
                    <td key={id}>{check(PLANS[id].features.includes(f))}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="faq" className="pw-container pw-faq">
        <h2>{t('Frequently asked questions')}</h2>
        {faqs.map(([q, a]) => (
          <details key={q} className="pw-faq-item">
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </section>

      <section id="contact" className="pw-container pw-contact-wrap">
        <div>
          <h2>{t('Talk to sales')}</h2>
          <p className="pw-lead">{t('Enterprise plans include SSO, audit logs, self-hosting, custom domains, invoicing and a dedicated success manager.')}</p>
        </div>
        <ContactSalesForm />
      </section>
    </MarketingLayout>
  );
}
