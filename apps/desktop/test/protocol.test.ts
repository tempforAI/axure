import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCsp } from '../src/main/csp';
import { mimeType, resolveAppPath } from '../src/main/protocol';

const root = path.resolve('/opt/prototyle/dist/renderer');

describe('app:// protocol', () => {
  it('maps URLs into the renderer directory', () => {
    expect(resolveAppPath(root, 'app://renderer/index.html')).toBe(path.join(root, 'index.html'));
    expect(resolveAppPath(root, 'app://renderer/')).toBe(path.join(root, 'index.html'));
    expect(resolveAppPath(root, 'app://renderer/assets/a%20b.js?x=1#h')).toBe(path.join(root, 'assets', 'a b.js'));
  });

  it('blocks traversal and foreign hosts', () => {
    expect(resolveAppPath(root, 'app://renderer/../secrets.txt')).toBe(path.join(root, 'secrets.txt')); // URL parser collapses ..
    // Encoded dot segments are normalised by the URL parser and stay inside the root.
    expect(resolveAppPath(root, 'app://renderer/%2e%2e/%2e%2e/etc/passwd')).toBe(path.join(root, 'etc', 'passwd'));
    expect(resolveAppPath(root, 'app://renderer/..%2f..%2fetc%2fpasswd')).toBeNull();
    expect(resolveAppPath(root, 'app://renderer/a%5c..%5c..%5cx')).toBeNull();
    expect(resolveAppPath(root, 'app://renderer/%00x')).toBeNull();
    expect(resolveAppPath(root, 'app://other/index.html')).toBeNull();
    expect(resolveAppPath(root, 'file:///etc/passwd')).toBeNull();
    expect(resolveAppPath(root, 'app://renderer/%E0%A4%A')).toBeNull();
  });

  it('knows common MIME types', () => {
    expect(mimeType('a.js')).toMatch(/javascript/);
    expect(mimeType('a.css')).toMatch(/css/);
    expect(mimeType('a.unknown')).toBe('application/octet-stream');
  });
});

describe('CSP', () => {
  it('is strict in production and allows the configured server', () => {
    const csp = buildCsp({ serverUrl: 'https://api.example.com' });
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).toContain('connect-src');
    expect(csp).toMatch(/connect-src[^;]*https:\/\/api\.example\.com/);
    expect(csp).toMatch(/connect-src[^;]*wss:\/\/api\.example\.com/);
    expect(csp).toContain("object-src 'none'");
  });

  it('relaxes scripts only for the dev server', () => {
    const csp = buildCsp({ devServerUrl: 'http://127.0.0.1:5174', serverUrl: 'http://localhost:4000' });
    expect(csp).toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp).toMatch(/connect-src[^;]*ws:\/\/127\.0\.0\.1:5174/);
    expect(csp).toMatch(/connect-src[^;]*ws:\/\/localhost:4000/);
  });
});
