/**
 * Minimal i18n. Keys are the English source strings; the zh-CN dictionary lives in ./i18n-zh.ts.
 */
import { useSyncExternalStore } from 'react';
import { ZH_CN } from './i18n-zh';

export type Locale = 'zh-CN' | 'en';

const dictionaries: Record<string, Record<string, string>> = { 'zh-CN': { ...ZH_CN }, en: {} };
let current: Locale = detectLocale();
const listeners = new Set<() => void>();

export function detectLocale(): Locale {
  try {
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    const langs = nav ? [...(nav.languages ?? []), nav.language] : [];
    const lang = langs.find(Boolean) ?? 'en';
    return String(lang).toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
  } catch {
    return 'en';
  }
}

export function getLocale(): Locale {
  return current;
}

export function setLocale(l: Locale): void {
  if (l === current) return;
  current = l;
  for (const fn of [...listeners]) fn();
}

export function registerMessages(locale: string, dict: Record<string, string>): void {
  dictionaries[locale] = { ...(dictionaries[locale] ?? {}), ...dict };
  if (locale === current) for (const fn of [...listeners]) fn();
}

export function t(key: string, params?: Record<string, string | number>): string {
  const dict = dictionaries[current];
  let s = (dict && dict[key]) ?? key;
  if (params) {
    s = s.replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m));
  }
  return s;
}

export function subscribeLocale(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** React hook: returns `t` and re-renders when the locale changes. */
export function useT(): typeof t {
  useSyncExternalStore(subscribeLocale, getLocale, getLocale);
  return t;
}
