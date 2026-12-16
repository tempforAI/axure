import { detectLocale, getLocale, registerMessages, setLocale, t, useT, type Locale } from '@prototyle/editor/i18n';
import { WEB_ZH_CN } from './i18n-zh';

export { t, useT, getLocale, type Locale };

const KEY = 'prototyle.locale';

/** Register the web app's own zh-CN strings and apply the saved (or detected) language. */
export function initI18n(): void {
  registerMessages('zh-CN', WEB_ZH_CN);
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {
    /* ignore */
  }
  applyLocale(saved === 'zh-CN' || saved === 'en' ? saved : detectLocale(), false);
}

export function applyLocale(locale: Locale, persist = true): void {
  setLocale(locale);
  document.documentElement.lang = locale === 'zh-CN' ? 'zh-CN' : 'en';
  if (persist) {
    try {
      localStorage.setItem(KEY, locale);
    } catch {
      /* ignore */
    }
  }
}

export function isZh(): boolean {
  return getLocale() === 'zh-CN';
}
