import type { OAuthProvider } from '@prototyle/api';
import { LogIn } from 'lucide-react';
import { useT } from '../i18n';

/** Provider names and accent colours. Brand logos are intentionally not drawn: a coloured initial stands in. */
export const PROVIDER_META: Record<OAuthProvider, { name: string; nameZh: string; color: string }> = {
  google: { name: 'Google', nameZh: 'Google', color: '#4285f4' },
  apple: { name: 'Apple', nameZh: 'Apple', color: '#1f2329' },
  wechat: { name: 'WeChat', nameZh: '微信', color: '#07c160' },
  alipay: { name: 'Alipay', nameZh: '支付宝', color: '#1677ff' },
  facebook: { name: 'Facebook', nameZh: 'Facebook', color: '#1877f2' },
  github: { name: 'GitHub', nameZh: 'GitHub', color: '#24292f' },
  microsoft: { name: 'Microsoft', nameZh: '微软', color: '#5e5e5e' },
};

export function providerName(p: string, zh: boolean): string {
  const m = PROVIDER_META[p as OAuthProvider];
  if (!m) return p === 'sso' ? 'SSO' : p === 'password' ? 'Email' : p;
  return zh ? m.nameZh : m.name;
}

export function ProviderInitial({ provider }: { provider: string }) {
  const m = PROVIDER_META[provider as OAuthProvider];
  return (
    <span className="pw-provider-initial" style={{ background: m?.color ?? '#646a73' }} aria-hidden>
      {(m?.name ?? provider).slice(0, 1).toUpperCase()}
    </span>
  );
}

export function ProviderButton({ provider, onClick, zh }: { provider: OAuthProvider; onClick(): void; zh: boolean }) {
  const t = useT();
  return (
    <button type="button" className="pw-btn pw-btn-block pw-provider" onClick={onClick} data-provider={provider}>
      <ProviderInitial provider={provider} />
      <span>{t('Continue with {provider}', { provider: providerName(provider, zh) })}</span>
      <LogIn size={15} className="pw-provider-arrow" />
    </button>
  );
}
