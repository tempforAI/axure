export interface CspOptions {
  /** Vite dev server origin in development (allows HMR + the React refresh preamble). */
  devServerUrl?: string | null;
  /** Configured cloud server; the renderer may talk to it over HTTP(S) and WebSocket. */
  serverUrl?: string | null;
}

function origins(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const u = new URL(raw);
    const ws = u.protocol === 'https:' ? `wss://${u.host}` : `ws://${u.host}`;
    return [u.origin, ws];
  } catch {
    return [];
  }
}

/**
 * Content-Security-Policy for the renderer. Scripts only come from the app itself; network access is
 * limited to the configured cloud server. Images and inline frames may show remote content because
 * prototypes embed them (they never get Node or preload access: sandboxed, no node integration).
 */
export function buildCsp(opts: CspOptions = {}): string {
  const dev = opts.devServerUrl ? origins(opts.devServerUrl) : [];
  const server = origins(opts.serverUrl);
  const script = ["'self'", ...(dev.length ? ["'unsafe-inline'", dev[0]] : [])];
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': script,
    'style-src': ["'self'", "'unsafe-inline'", ...dev.slice(0, 1)],
    'img-src': ["'self'", 'data:', 'blob:', 'https:', 'http:'],
    'media-src': ["'self'", 'data:', 'blob:', 'https:'],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'", 'data:', 'blob:', ...dev, ...server],
    'frame-src': ["'self'", 'blob:', 'data:', 'https:', 'http:'],
    'worker-src': ["'self'", 'blob:'],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'none'"],
    'frame-ancestors': ["'none'"],
  };
  return Object.entries(directives)
    .map(([k, v]) => `${k} ${[...new Set(v)].join(' ')}`)
    .join('; ');
}
