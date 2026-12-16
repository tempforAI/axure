import { PLANS, type Currency, type Plan, type PlanFeature, type PlanId } from '@prototyle/api';
import { getLocale, t } from '../i18n';

export function planName(id: PlanId): string {
  const p = PLANS[id];
  return getLocale() === 'zh-CN' ? p.nameZh : p.name;
}

export function planTagline(p: Plan): string {
  return getLocale() === 'zh-CN' ? p.taglineZh : p.tagline;
}

export function defaultCurrency(): Currency {
  return getLocale() === 'zh-CN' ? 'cny' : 'usd';
}

export const FEATURE_ORDER: PlanFeature[] = [
  'basicWidgets',
  'interactions',
  'comments',
  'allWidgets',
  'advancedInteractions',
  'adaptiveViews',
  'export',
  'noWatermark',
  'passwordShare',
  'shareExpiry',
  'teamWorkspace',
  'roles',
  'realtime',
  'connectors',
  'webhooks',
  'teamLibraries',
  'sso',
  'auditLog',
  'selfHost',
  'customDomain',
  'prioritySupport',
];

export function featureLabel(f: PlanFeature): string {
  const labels: Record<PlanFeature, string> = {
    basicWidgets: t('Basic widgets'),
    allWidgets: t('All widgets and libraries'),
    interactions: t('Interactions'),
    advancedInteractions: t('Conditions, variables and expressions'),
    adaptiveViews: t('Adaptive views'),
    export: t('HTML, image and PDF export'),
    noWatermark: t('No watermark on shares'),
    passwordShare: t('Password-protected shares'),
    shareExpiry: t('Share link expiry'),
    comments: t('Comments on prototypes'),
    teamWorkspace: t('Team workspace'),
    roles: t('Roles and permissions'),
    realtime: t('Real-time co-editing'),
    connectors: t('Feishu, Slack, DingTalk, WeCom and Teams connectors'),
    webhooks: t('Webhooks'),
    teamLibraries: t('Shared team libraries'),
    sso: t('Single sign-on (OIDC / SAML)'),
    auditLog: t('Audit log'),
    selfHost: t('Self-hosting'),
    prioritySupport: t('Priority support'),
    customDomain: t('Custom domain'),
  };
  return labels[f];
}

export function limitText(n: number, unit?: 'mb' | 'days'): string {
  if (n < 0) return t('Unlimited');
  if (unit === 'mb') return n >= 1024 ? `${Math.round(n / 1024)} GB` : `${n} MB`;
  if (unit === 'days') return t('{n} days', { n });
  return String(n);
}
