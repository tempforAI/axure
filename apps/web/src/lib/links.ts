import { appRootUrl } from '../config';
import { safeRedirect } from './redirect';

/**
 * Turn a link from the server (notification, connector) into an in-app route when it points at this app.
 * Returns { route } for app routes, { external } for other http(s) URLs, or null if unusable.
 */
export function resolveLink(link: string | null | undefined): { route: string } | { external: string } | null {
  if (!link) return null;
  if (link.startsWith('#/')) return { route: safeRedirect(link.slice(1)) };
  if (link.startsWith('/')) return { route: safeRedirect(link) };
  try {
    const u = new URL(link);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const root = new URL(appRootUrl());
    if (u.origin === root.origin && u.hash.startsWith('#/')) return { route: safeRedirect(u.hash.slice(1)) };
    if (u.origin === root.origin && u.pathname.startsWith(`${root.pathname.replace(/\/$/, '')}/s/`)) return { route: u.pathname.slice(root.pathname.replace(/\/$/, '').length) };
    return { external: u.toString() };
  } catch {
    return null;
  }
}

export function openExternal(url: string): void {
  try {
    const u = new URL(url, window.location.href);
    if (u.protocol !== 'https:' && u.protocol !== 'http:' && u.protocol !== 'mailto:') return;
    window.open(u.toString(), '_blank', 'noopener,noreferrer');
  } catch {
    /* ignore invalid URLs */
  }
}
