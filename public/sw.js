/* ==========================================================================
 * Unified Control System — Service Worker
 *
 * HOW TO RELEASE AN UPDATE:
 *   1. Bump SW_VERSION below (e.g., '2.0.0' -> '2.0.1').
 *   2. Rebuild the frontend (`npm run build:web`).
 *   3. Restart or leave the server running (sw.js & index.html are served
 *      with no-store/no-cache so browsers detect the new SW immediately).
 *   4. Clients receive the non-blocking "Update available" prompt and only
 *      activate/reload when the user taps "Reload".
 *
 * CACHING GUARANTEES:
 *   - App shell & hashed JS/CSS bundles only.
 *   - /api/*, /ws, non-GET requests, sw.js, and precache-manifest.json are
 *     strictly NETWORK-ONLY. Live device state is never cached or faked.
 *   - No Background Sync or command queueing — Lock/Sleep/Power/Close Apps
 *     are never queued or replayed on reconnect.
 * ========================================================================== */

const SW_VERSION = '2.3.5';
const CACHE_SHELL = `room-shell-v${SW_VERSION}`;
const CACHE_ASSETS = `room-assets-v${SW_VERSION}`;
const KEEP_CACHES = new Set([CACHE_SHELL, CACHE_ASSETS]);

const SHELL_PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  './favicon.ico',
  './icons/favicon-16x16.png',
  './icons/favicon-32x32.png',
  './icons/apple-touch-icon.png',
  './icons/icon-192x192.png',
  './icons/icon-512x512.png',
  './icons/icon-maskable-512x512.png',
];

const HASHED_ASSET_RE = /\/assets\/.+-[a-zA-Z0-9_-]{6,}\.(js|css|woff2?)$/i;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const shellCache = await caches.open(CACHE_SHELL);
      await shellCache.addAll(SHELL_PRECACHE);

      // Cache exact hashed JS/CSS bundles emitted by Vite build
      try {
        const res = await fetch('./precache-manifest.json', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          const assets = Array.isArray(data?.assets) ? data.assets : [];
          if (assets.length > 0) {
            const assetsCache = await caches.open(CACHE_ASSETS);
            await assetsCache.addAll(assets);
          }
        }
      } catch (err) {
        console.debug('[SW] Skipping precache-manifest:', err);
      }
      // Do NOT call skipWaiting() here — wait for explicit user "Reload" message.
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => !KEEP_CACHES.has(key)).map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.headers.get('upgrade') === 'websocket') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const pathname = url.pathname;

  // Strictly network-only: API, live WebSocket, SW script, and precache manifest
  if (
    pathname.startsWith('/api/') ||
    pathname === '/api' ||
    pathname.startsWith('/ws') ||
    pathname.endsWith('/sw.js') ||
    pathname.endsWith('/precache-manifest.json')
  ) {
    return;
  }

  // 1. Navigations / entry HTML -> Network-first with cached shell fallback
  const accept = request.headers.get('accept') || '';
  if (request.mode === 'navigate' || accept.includes('text/html')) {
    event.respondWith(
      (async () => {
        try {
          const networkRes = await fetch(request, { cache: 'no-store' });
          if (networkRes && networkRes.status === 200) {
            const cache = await caches.open(CACHE_SHELL);
            cache.put('./index.html', networkRes.clone()).catch(() => {});
          }
          return networkRes;
        } catch {
          const cache = await caches.open(CACHE_SHELL);
          return (
            (await cache.match('./index.html')) ||
            (await cache.match('./')) ||
            (await caches.match('./index.html')) ||
            new Response('Offline — laptop unreachable.', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            })
          );
        }
      })()
    );
    return;
  }

  // 2. Hashed build assets (JS/CSS/fonts) -> Cache-first
  if (HASHED_ASSET_RE.test(pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_ASSETS);
        const cached = await cache.match(request);
        if (cached) return cached;
        const networkRes = await fetch(request);
        if (networkRes && networkRes.status === 200) {
          cache.put(request, networkRes.clone()).catch(() => {});
        }
        return networkRes;
      })()
    );
    return;
  }

  // 3. Non-hashed static assets (icons, splash, manifest, svg) -> Stale-while-revalidate
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_SHELL);
      const cached = await cache.match(request);
      const fetchPromise = fetch(request)
        .then((networkRes) => {
          if (networkRes && networkRes.status === 200) {
            cache.put(request, networkRes.clone()).catch(() => {});
          }
          return networkRes;
        })
        .catch(() => null);

      if (cached) return cached;
      const fresh = await fetchPromise;
      return fresh || new Response('', { status: 504 });
    })()
  );
});
