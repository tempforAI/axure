/* Prototyle service worker: keeps the app shell available offline.
 * - index.html / navigations: network first, falling back to the cached shell.
 * - hashed build assets (assets/*): cache first (they never change once built).
 * - other same-origin GETs (player bundle, icons, manifest): stale-while-revalidate.
 * API calls and cross-origin requests are never cached. */
const VERSION = 'v1';
const SHELL_CACHE = `prototyle-shell-${VERSION}`;
const ASSET_CACHE = `prototyle-assets-${VERSION}`;
const scope = new URL(self.registration.scope);
const SHELL = ['./', './index.html', './manifest.webmanifest', './favicon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const shell = await caches.open(SHELL_CACHE);
      await shell.addAll(SHELL.map((p) => new URL(p, scope).toString())).catch(() => undefined);
      // Pre-cache every built file so the editor works offline right after the first visit.
      try {
        const res = await fetch(new URL('./precache-manifest.json', scope), { cache: 'no-store' });
        if (res.ok) {
          const { files } = await res.json();
          const assets = await caches.open(ASSET_CACHE);
          await Promise.all(
            (files || []).map((f) =>
              assets.add(new URL(f, scope).toString()).catch(() => undefined),
            ),
          );
        }
      } catch {
        /* offline during install: runtime caching fills in later */
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([SHELL_CACHE, ASSET_CACHE]);
      for (const key of await caches.keys()) if (key.startsWith('prototyle-') && !keep.has(key)) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

function isShellRequest(req, url) {
  return req.mode === 'navigate' || url.pathname === scope.pathname || url.pathname.endsWith('/index.html');
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  if (url.pathname.includes('/api/')) return;

  if (isShellRequest(req, url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        try {
          const res = await fetch(req);
          if (res.ok) await cache.put(new URL('./index.html', scope).toString(), res.clone());
          return res;
        } catch {
          return (await cache.match(new URL('./index.html', scope).toString())) || (await cache.match(new URL('./', scope).toString())) || Response.error();
        }
      })(),
    );
    return;
  }

  if (url.pathname.startsWith(`${scope.pathname}assets/`)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(ASSET_CACHE);
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) await cache.put(req, res.clone());
        return res;
      })(),
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(ASSET_CACHE);
      const hit = await cache.match(req);
      const network = fetch(req)
        .then(async (res) => {
          if (res.ok) await cache.put(req, res.clone());
          return res;
        })
        .catch(() => undefined);
      return hit || (await network) || Response.error();
    })(),
  );
});
