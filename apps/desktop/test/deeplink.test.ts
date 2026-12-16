import { describe, expect, it } from 'vitest';
import { deepLinkFromArgv, parseAuthDeepLink } from '../src/main/deeplink';
import { isSafeExternalUrl, normalizeServerUrl } from '../src/main/url';

describe('parseAuthDeepLink', () => {
  it('extracts the one-time code', () => {
    expect(parseAuthDeepLink('prototyle://auth/callback?code=abcDEF123_-xyz')).toEqual({ code: 'abcDEF123_-xyz' });
    expect(parseAuthDeepLink('prototyle://auth/callback/?code=abcdefgh')).toEqual({ code: 'abcdefgh' });
  });

  it('passes errors through', () => {
    expect(parseAuthDeepLink('prototyle://auth/callback?error=sso_required&error_description=Use%20SSO')).toEqual({ error: 'sso_required', description: 'Use SSO' });
  });

  it('rejects other schemes, routes and malformed codes', () => {
    expect(parseAuthDeepLink('https://auth/callback?code=abcdefgh')).toBeNull();
    expect(parseAuthDeepLink('prototyle://other/callback?code=abcdefgh')).toBeNull();
    expect(parseAuthDeepLink('prototyle://auth/callback')).toBeNull();
    expect(parseAuthDeepLink('prototyle://auth/callback?code=short')).toBeNull();
    expect(parseAuthDeepLink('prototyle://auth/callback?code=has%20space%20inside')).toBeNull();
    expect(parseAuthDeepLink('not a url')).toBeNull();
    expect(parseAuthDeepLink(42)).toBeNull();
  });

  it('finds the link on argv', () => {
    expect(deepLinkFromArgv(['/usr/bin/prototyle', '--flag', 'prototyle://auth/callback?code=abcdefgh'])).toBe('prototyle://auth/callback?code=abcdefgh');
    expect(deepLinkFromArgv(['/usr/bin/prototyle'])).toBeNull();
  });
});

describe('external URLs', () => {
  it('allows only http(s) without credentials', () => {
    expect(isSafeExternalUrl('https://example.com/a')).toBe(true);
    expect(isSafeExternalUrl('http://example.com')).toBe(true);
    expect(isSafeExternalUrl('file:///etc/passwd')).toBe(false);
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeExternalUrl('smb://host/share')).toBe(false);
    expect(isSafeExternalUrl('https://user:pw@example.com')).toBe(false);
  });

  it('normalises server URLs', () => {
    expect(normalizeServerUrl('https://api.example.com/')).toBe('https://api.example.com');
    expect(normalizeServerUrl('https://example.com/prototyle/')).toBe('https://example.com/prototyle');
    expect(normalizeServerUrl('  ')).toBe('');
    expect(normalizeServerUrl('ftp://x')).toBeNull();
    expect(normalizeServerUrl('https://x/?a=1')).toBeNull();
  });
});
