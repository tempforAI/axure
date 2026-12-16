export type PlanId = 'free' | 'pro' | 'team' | 'enterprise';
export type BillingInterval = 'month' | 'year';
export type Currency = 'usd' | 'cny';

export interface PlanLimits {
  /** Cloud projects per workspace; -1 = unlimited. */
  cloudProjects: number;
  /** Storage in MB; -1 = unlimited. */
  storageMb: number;
  /** Days of version history kept; -1 = unlimited. */
  versionHistoryDays: number;
  /** Published prototypes per workspace; -1 = unlimited. */
  shares: number;
}

export type PlanFeature =
  | 'basicWidgets'
  | 'allWidgets'
  | 'interactions'
  | 'advancedInteractions'
  | 'adaptiveViews'
  | 'export'
  | 'noWatermark'
  | 'passwordShare'
  | 'shareExpiry'
  | 'comments'
  | 'teamWorkspace'
  | 'roles'
  | 'realtime'
  | 'connectors'
  | 'webhooks'
  | 'teamLibraries'
  | 'sso'
  | 'auditLog'
  | 'selfHost'
  | 'prioritySupport'
  | 'customDomain';

export interface Plan {
  id: PlanId;
  name: string;
  nameZh: string;
  tagline: string;
  taglineZh: string;
  /** Price per seat (team) or per account (pro), in minor units (cents / fen). */
  prices: Record<Currency, Record<BillingInterval, number>> | null;
  perSeat: boolean;
  minSeats: number;
  limits: PlanLimits;
  features: PlanFeature[];
  /** Sales-assisted plan (enterprise). */
  contactSales: boolean;
}

const BASE_FEATURES: PlanFeature[] = ['basicWidgets', 'interactions', 'comments'];
const PRO_FEATURES: PlanFeature[] = [...BASE_FEATURES, 'allWidgets', 'advancedInteractions', 'adaptiveViews', 'export', 'noWatermark', 'passwordShare', 'shareExpiry'];
const TEAM_FEATURES: PlanFeature[] = [...PRO_FEATURES, 'teamWorkspace', 'roles', 'realtime', 'connectors', 'webhooks', 'teamLibraries'];
const ENTERPRISE_FEATURES: PlanFeature[] = [...TEAM_FEATURES, 'sso', 'auditLog', 'selfHost', 'prioritySupport', 'customDomain'];

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: 'free',
    name: 'Free',
    nameZh: '免费版',
    tagline: 'For trying Prototyle and small personal projects',
    taglineZh: '适合试用和小型个人项目',
    prices: { usd: { month: 0, year: 0 }, cny: { month: 0, year: 0 } },
    perSeat: false,
    minSeats: 1,
    limits: { cloudProjects: 3, storageMb: 100, versionHistoryDays: 7, shares: 3 },
    features: BASE_FEATURES,
    contactSales: false,
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    nameZh: '个人专业版',
    tagline: 'Unlimited projects and every prototyping feature',
    taglineZh: '项目不限，全部原型功能',
    // $6 / month, $60 / year; ¥39 / month, ¥390 / year (two months free when paid yearly)
    prices: { usd: { month: 600, year: 6000 }, cny: { month: 3900, year: 39000 } },
    perSeat: false,
    minSeats: 1,
    limits: { cloudProjects: -1, storageMb: 10_240, versionHistoryDays: 365, shares: -1 },
    features: PRO_FEATURES,
    contactSales: false,
  },
  team: {
    id: 'team',
    name: 'Team',
    nameZh: '团队版',
    tagline: 'Shared workspace, roles, real-time co-editing and connectors',
    taglineZh: '团队空间、权限、实时协作和连接器',
    // $10 / seat / month, $100 / seat / year; ¥69 / seat / month, ¥690 / seat / year
    prices: { usd: { month: 1000, year: 10000 }, cny: { month: 6900, year: 69000 } },
    perSeat: true,
    minSeats: 2,
    limits: { cloudProjects: -1, storageMb: 102_400, versionHistoryDays: -1, shares: -1 },
    features: TEAM_FEATURES,
    contactSales: false,
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    nameZh: '企业版',
    tagline: 'SSO, audit logs, self-hosting and dedicated support',
    taglineZh: '单点登录、审计日志、私有部署和专属支持',
    prices: null,
    perSeat: true,
    minSeats: 20,
    limits: { cloudProjects: -1, storageMb: -1, versionHistoryDays: -1, shares: -1 },
    features: ENTERPRISE_FEATURES,
    contactSales: true,
  },
};

export const PLAN_ORDER: PlanId[] = ['free', 'pro', 'team', 'enterprise'];

export function planHas(plan: PlanId, feature: PlanFeature): boolean {
  return PLANS[plan].features.includes(feature);
}

export function withinLimit(limit: number, used: number): boolean {
  return limit < 0 || used < limit;
}

/** Total price in minor units for a plan, interval, currency and seat count. Null for sales-assisted plans. */
export function priceFor(plan: PlanId, interval: BillingInterval, currency: Currency, seats = 1): number | null {
  const p = PLANS[plan];
  if (!p.prices) return null;
  const unit = p.prices[currency][interval];
  return p.perSeat ? unit * Math.max(p.minSeats, seats) : unit;
}

export function formatPrice(minor: number, currency: Currency, locale = currency === 'cny' ? 'zh-CN' : 'en-US'): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: currency.toUpperCase(), minimumFractionDigits: minor % 100 ? 2 : 0 }).format(minor / 100);
}

/** Percentage saved by paying yearly instead of monthly. */
export function yearlySavingPercent(plan: PlanId, currency: Currency): number {
  const p = PLANS[plan].prices;
  if (!p || !p[currency].month) return 0;
  return Math.round((1 - p[currency].year / (p[currency].month * 12)) * 100);
}
