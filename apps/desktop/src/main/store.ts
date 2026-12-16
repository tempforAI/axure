import fs from 'node:fs';
import path from 'node:path';
import type { DesktopSettings, LanguageSetting, RecentFile, ThemeSetting, WindowBounds } from '../shared/ipc';
import { isProjectPath } from './grants';
import { normalizeServerUrl } from './url';

export const DEFAULT_SETTINGS: DesktopSettings = {
  serverUrl: 'http://localhost:4000',
  webAppUrl: '',
  theme: 'system',
  language: 'auto',
};

export const MAX_RECENT = 15;

/** Write a file atomically: write a temp file next to it, flush, then rename over the target. */
export function writeFileAtomic(file: string, data: string | Uint8Array, mode = 0o644): void {
  const dir = path.dirname(file);
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`);
  const fd = fs.openSync(tmp, 'w', mode);
  try {
    fs.writeFileSync(fd, data);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  try {
    fs.renameSync(tmp, file);
  } catch (err) {
    // Windows can refuse to rename over a file that another process holds open; fall back to copy.
    try {
      fs.copyFileSync(tmp, file);
      fs.unlinkSync(tmp);
    } catch {
      try {
        fs.unlinkSync(tmp);
      } catch {
        /* ignore */
      }
      throw err;
    }
  }
}

/**
 * Save a project file: keep the previous version as `<name>.prototyle.bak`, then write atomically.
 */
export function saveWithBackup(file: string, content: string): void {
  if (fs.existsSync(file)) {
    try {
      fs.copyFileSync(file, `${file}.bak`);
    } catch {
      /* a failed backup must not block saving */
    }
  }
  writeFileAtomic(file, content);
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

const THEMES: ThemeSetting[] = ['system', 'light', 'dark'];
const LANGUAGES: LanguageSetting[] = ['auto', 'zh-CN', 'en'];

function validBounds(b: unknown): WindowBounds | undefined {
  if (!b || typeof b !== 'object') return undefined;
  const o = b as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : undefined);
  const width = num(o.width);
  const height = num(o.height);
  if (!width || !height || width < 400 || height < 300 || width > 20000 || height > 20000) return undefined;
  return { x: num(o.x), y: num(o.y), width, height, maximized: o.maximized === true };
}

/** Merge an untrusted patch into settings, dropping unknown keys and invalid values. */
export function sanitizeSettings(patch: unknown, base: DesktopSettings = DEFAULT_SETTINGS): DesktopSettings {
  const out: DesktopSettings = { ...base };
  if (!patch || typeof patch !== 'object') return out;
  const p = patch as Record<string, unknown>;
  if ('serverUrl' in p) {
    const v = normalizeServerUrl(p.serverUrl);
    if (v) out.serverUrl = v;
  }
  if ('webAppUrl' in p) {
    const v = normalizeServerUrl(p.webAppUrl);
    if (v !== null) out.webAppUrl = v;
  }
  if (THEMES.includes(p.theme as ThemeSetting)) out.theme = p.theme as ThemeSetting;
  if (LANGUAGES.includes(p.language as LanguageSetting)) out.language = p.language as LanguageSetting;
  if ('windowBounds' in p) out.windowBounds = validBounds(p.windowBounds);
  return out;
}

export class SettingsStore {
  private file: string;
  private value: DesktopSettings;

  constructor(dir: string) {
    this.file = path.join(dir, 'settings.json');
    this.value = sanitizeSettings(readJson(this.file));
  }

  get(): DesktopSettings {
    return { ...this.value };
  }

  update(patch: unknown): DesktopSettings {
    this.value = sanitizeSettings(patch, this.value);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileAtomic(this.file, JSON.stringify(this.value, null, 2), 0o600);
    return this.get();
  }
}

export class RecentFilesStore {
  private file: string;
  private items: RecentFile[];

  constructor(dir: string, private platform: NodeJS.Platform = process.platform) {
    this.file = path.join(dir, 'recent-files.json');
    const raw = readJson(this.file);
    this.items = Array.isArray(raw) ? raw.filter((r): r is RecentFile => this.valid(r)).slice(0, MAX_RECENT) : [];
  }

  private valid(r: unknown): r is RecentFile {
    if (!r || typeof r !== 'object') return false;
    const o = r as Record<string, unknown>;
    return isProjectPath(o.path, this.platform) && typeof o.name === 'string' && typeof o.openedAt === 'string';
  }

  private same(a: string, b: string): boolean {
    return this.platform === 'win32' || this.platform === 'darwin' ? a.toLowerCase() === b.toLowerCase() : a === b;
  }

  list(): RecentFile[] {
    return this.items.map((r) => ({ ...r }));
  }

  has(p: string): boolean {
    return this.items.some((r) => this.same(r.path, p));
  }

  add(p: string, now = new Date()): RecentFile[] {
    const mod = this.platform === 'win32' ? path.win32 : path.posix;
    const name = mod.basename(p).replace(/\.prototyle$/i, '');
    this.items = [{ path: p, name, openedAt: now.toISOString() }, ...this.items.filter((r) => !this.same(r.path, p))].slice(0, MAX_RECENT);
    this.persist();
    return this.list();
  }

  remove(p: string): RecentFile[] {
    this.items = this.items.filter((r) => !this.same(r.path, p));
    this.persist();
    return this.list();
  }

  clear(): void {
    this.items = [];
    this.persist();
  }

  private persist() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileAtomic(this.file, JSON.stringify(this.items, null, 2));
  }
}
