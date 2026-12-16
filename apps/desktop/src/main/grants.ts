import path from 'node:path';
import { PROJECT_EXTENSION } from '../shared/ipc';

/**
 * The renderer never chooses a path on its own. A path becomes usable only after the user picked it
 * in a native dialog, the OS opened it (argv / open-file / second instance) or it was reopened from
 * the recent-files list. Everything the renderer sends back is checked against this set.
 */
export class PathGrants {
  private granted = new Set<string>();

  /** Normalise a path for comparison (resolved, and case-folded on case-insensitive platforms). */
  static key(p: string, platform: NodeJS.Platform = process.platform): string {
    const resolved = platform === 'win32' ? path.win32.resolve(p) : path.posix.resolve(p);
    return platform === 'win32' || platform === 'darwin' ? resolved.toLowerCase() : resolved;
  }

  constructor(private platform: NodeJS.Platform = process.platform) {}

  grant(p: string): string {
    const normalized = this.normalize(p);
    this.granted.add(PathGrants.key(normalized, this.platform));
    return normalized;
  }

  revoke(p: string): void {
    this.granted.delete(PathGrants.key(p, this.platform));
  }

  has(p: unknown): p is string {
    if (!isProjectPath(p, this.platform)) return false;
    return this.granted.has(PathGrants.key(p, this.platform));
  }

  private normalize(p: string): string {
    return this.platform === 'win32' ? path.win32.resolve(p) : path.posix.resolve(p);
  }
}

/** A project path is an absolute path to a `.prototyle` file without NUL bytes. */
export function isProjectPath(p: unknown, platform: NodeJS.Platform = process.platform): p is string {
  if (typeof p !== 'string' || p.length === 0 || p.length > 4096 || p.includes('\0')) return false;
  const mod = platform === 'win32' ? path.win32 : path.posix;
  if (!mod.isAbsolute(p)) return false;
  return p.toLowerCase().endsWith(PROJECT_EXTENSION);
}

/** Pick `.prototyle` file arguments from a command line (argv of this or a second instance). */
export function projectPathsFromArgv(argv: readonly string[], platform: NodeJS.Platform = process.platform): string[] {
  const mod = platform === 'win32' ? path.win32 : path.posix;
  return argv.filter((a) => !a.startsWith('-') && isProjectPath(mod.resolve(a), platform)).map((a) => mod.resolve(a));
}

/** Make a safe file name from a suggestion coming from the renderer. */
export function sanitizeFileName(name: unknown, fallback = 'Untitled'): string {
  const raw = typeof name === 'string' ? name : '';
  // Strip directories, control and reserved characters.
  const base = raw.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  let cleaned = base.replace(/[\u0000-\u001f<>:"|?*]/g, '_').replace(/^\.+/, '').trim().slice(0, 200);
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(cleaned)) cleaned = `_${cleaned}`;
  return cleaned || fallback;
}

/** Ensure a file name carries the given extension (e.g. `.prototyle`). */
export function withExtension(name: string, ext: string): string {
  return name.toLowerCase().endsWith(ext.toLowerCase()) ? name : `${name}${ext}`;
}
