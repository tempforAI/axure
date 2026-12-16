import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, MAX_RECENT, RecentFilesStore, sanitizeSettings, saveWithBackup, SettingsStore, writeFileAtomic } from '../src/main/store';
import { TokenVault, type Encryptor } from '../src/main/tokens';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prototyle-desktop-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('settings', () => {
  it('starts with defaults and persists valid updates', () => {
    const s = new SettingsStore(dir);
    expect(s.get()).toEqual(DEFAULT_SETTINGS);
    s.update({ serverUrl: 'https://api.example.com/', theme: 'dark', language: 'zh-CN' });
    const reloaded = new SettingsStore(dir).get();
    expect(reloaded.serverUrl).toBe('https://api.example.com');
    expect(reloaded.theme).toBe('dark');
    expect(reloaded.language).toBe('zh-CN');
  });

  it('drops invalid values and unknown keys', () => {
    const v = sanitizeSettings({ serverUrl: 'javascript:alert(1)', theme: 'neon', language: 'fr', evil: true, windowBounds: { width: 10, height: 10 } });
    expect(v).toEqual({ ...DEFAULT_SETTINGS, windowBounds: undefined });
    expect(sanitizeSettings({ windowBounds: { x: 10, y: 20, width: 1200, height: 800, maximized: true } }).windowBounds).toEqual({ x: 10, y: 20, width: 1200, height: 800, maximized: true });
  });

  it('survives a corrupt settings file', () => {
    fs.writeFileSync(path.join(dir, 'settings.json'), '{not json');
    expect(new SettingsStore(dir).get()).toEqual(DEFAULT_SETTINGS);
  });
});

describe('recent files', () => {
  it('keeps most recent first, de-duplicated and bounded', () => {
    const r = new RecentFilesStore(dir, 'linux');
    for (let i = 0; i < MAX_RECENT + 5; i++) r.add(`/p/f${i}.prototyle`);
    r.add('/p/f3.prototyle');
    const list = new RecentFilesStore(dir, 'linux').list();
    expect(list).toHaveLength(MAX_RECENT);
    expect(list[0]).toMatchObject({ path: '/p/f3.prototyle', name: 'f3' });
    expect(list.filter((x) => x.path === '/p/f3.prototyle')).toHaveLength(1);
  });

  it('ignores invalid persisted entries and supports remove/clear', () => {
    fs.writeFileSync(path.join(dir, 'recent-files.json'), JSON.stringify([{ path: 'relative.prototyle', name: 'x', openedAt: 'now' }, { path: '/ok.prototyle', name: 'ok', openedAt: 'now' }]));
    const r = new RecentFilesStore(dir, 'linux');
    expect(r.list().map((x) => x.path)).toEqual(['/ok.prototyle']);
    expect(r.has('/ok.prototyle')).toBe(true);
    r.remove('/ok.prototyle');
    expect(r.list()).toEqual([]);
    r.add('/a.prototyle');
    r.clear();
    expect(new RecentFilesStore(dir, 'linux').list()).toEqual([]);
  });
});

describe('atomic save', () => {
  it('writes atomically and keeps a .bak of the previous version', () => {
    const file = path.join(dir, 'demo.prototyle');
    saveWithBackup(file, 'v1');
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
    saveWithBackup(file, 'v2');
    expect(fs.readFileSync(file, 'utf8')).toBe('v2');
    expect(fs.readFileSync(`${file}.bak`, 'utf8')).toBe('v1');
    expect(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('writes binary data', () => {
    const file = path.join(dir, 'a.bin');
    writeFileAtomic(file, new Uint8Array([1, 2, 3]));
    expect([...fs.readFileSync(file)]).toEqual([1, 2, 3]);
  });
});

describe('token vault', () => {
  const fakeEnc = (available: boolean): Encryptor => ({
    isEncryptionAvailable: () => available,
    encryptString: (s) => Buffer.from(`enc:${Buffer.from(s).toString('base64')}`),
    decryptString: (b) => Buffer.from(b.toString().slice(4), 'base64').toString(),
    getSelectedStorageBackend: () => 'gnome_libsecret',
  });
  const tokens = { accessToken: 'a.b.c', refreshToken: 'r', expiresIn: 900 };

  it('persists encrypted tokens', () => {
    new TokenVault(dir, fakeEnc(true)).set(tokens);
    const raw = fs.readFileSync(path.join(dir, 'auth.bin'), 'utf8');
    expect(raw).not.toContain('a.b.c');
    expect(new TokenVault(dir, fakeEnc(true)).get()).toEqual(tokens);
  });

  it('keeps tokens in memory only when encryption is unavailable', () => {
    const v = new TokenVault(dir, fakeEnc(false));
    v.set(tokens);
    expect(v.get()).toEqual(tokens);
    expect(fs.existsSync(path.join(dir, 'auth.bin'))).toBe(false);
  });

  it('clears tokens and rejects malformed ones', () => {
    const v = new TokenVault(dir, fakeEnc(true));
    v.set(tokens);
    v.set(null);
    expect(v.get()).toBeNull();
    expect(new TokenVault(dir, fakeEnc(true)).get()).toBeNull();
    expect(() => v.set({ accessToken: '', refreshToken: 'x', expiresIn: 1 })).toThrow();
  });
});
