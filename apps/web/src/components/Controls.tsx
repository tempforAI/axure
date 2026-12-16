import { Languages, Monitor, Moon, Sun } from 'lucide-react';
import { applyLocale, getLocale, useT } from '../i18n';
import { useAuth } from '../store/auth';
import { useUi, type ThemePref } from '../store/ui';

export function LanguageSwitcher({ compact }: { compact?: boolean }) {
  const t = useT();
  const locale = getLocale();
  const api = useAuth((s) => s.api);
  const signedIn = useAuth((s) => s.status === 'signedIn');
  const next = locale === 'zh-CN' ? 'en' : 'zh-CN';
  return (
    <button
      type="button"
      className="pw-icon-btn pw-lang"
      title={t('Language')}
      aria-label={t('Language')}
      onClick={() => {
        applyLocale(next);
        if (api && signedIn) void api.updateMe({ locale: next }).catch(() => undefined);
      }}
    >
      <Languages size={17} />
      {!compact && <span>{locale === 'zh-CN' ? 'English' : '中文'}</span>}
    </button>
  );
}

const ORDER: ThemePref[] = ['light', 'dark', 'system'];

export function ThemeToggle() {
  const t = useT();
  const theme = useUi((s) => s.theme);
  const setTheme = useUi((s) => s.setTheme);
  const Icon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;
  const label = theme === 'dark' ? t('Dark') : theme === 'light' ? t('Light') : t('System');
  return (
    <button type="button" className="pw-icon-btn" title={`${t('Theme')}: ${label}`} aria-label={`${t('Theme')}: ${label}`} onClick={() => setTheme(ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length]!)}>
      <Icon size={17} />
    </button>
  );
}
