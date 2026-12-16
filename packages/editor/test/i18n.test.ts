import { afterEach, describe, expect, it } from 'vitest';
import { detectLocale, getLocale, registerMessages, setLocale, t } from '../src';
import { ZH_CN } from '../src/i18n-zh';
import { collectKeys } from './i18nKeys';

describe('i18n', () => {
  afterEach(() => setLocale('en'));

  it('returns the English key and interpolates params', () => {
    setLocale('en');
    expect(t('Save')).toBe('Save');
    expect(t('Insert {name}', { name: 'Box' })).toBe('Insert Box');
    expect(t('Unknown {x}')).toBe('Unknown {x}');
  });

  it('switches to zh-CN', () => {
    setLocale('zh-CN');
    expect(getLocale()).toBe('zh-CN');
    expect(t('Save')).toBe('保存');
    expect(t('Imported {n} rows', { n: 3 })).toBe('已导入 3 行');
  });

  it('registers extra messages', () => {
    registerMessages('en', { Greeting: 'Hello there' });
    setLocale('en');
    expect(t('Greeting')).toBe('Hello there');
  });

  it('detects the locale from navigator languages', () => {
    const nav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', { value: { languages: ['zh-TW'], language: 'zh-TW' }, configurable: true });
    expect(detectLocale()).toBe('zh-CN');
    Object.defineProperty(globalThis, 'navigator', { value: { languages: ['fr-FR'], language: 'fr-FR' }, configurable: true });
    expect(detectLocale()).toBe('en');
    Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true });
  });

  it('has a zh-CN translation for every editor string', () => {
    const missing = [...collectKeys()].filter((k) => !(k in ZH_CN));
    expect(missing).toEqual([]);
  });

  it('keeps placeholders in translations', () => {
    for (const [en, zh] of Object.entries(ZH_CN)) {
      const a = (en.match(/\{\w+\}/g) ?? []).sort();
      const b = (zh.match(/\{\w+\}/g) ?? []).sort();
      expect(b, en).toEqual(a);
    }
  });
});
