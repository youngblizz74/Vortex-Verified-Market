const BUILD_ID = '__VORTEX_BUILD_ID__';
const CACHE_PREFIX = 'vortex-admin-pwa-';
const LEGACY_CACHE_PREFIX = 'vortex-shell-';
const CACHE_NAME = `${CACHE_PREFIX}${BUILD_ID}`;
const ADMIN_SCOPE = '/admin/';

const ADMIN_APP_SHELL = [
  ADMIN_SCOPE,
  '/admin/manifest.webmanifest?v=bot3',
  '/admin-favicon.ico?v=bot3',
  '/admin-pwa-192x192.png?v=bot3',
  '/admin-pwa-512x512.png?v=bot3',
  '/admin-apple-touch-icon.png?v=bot3',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          ADMIN_APP_SHELL.map(async (asset) => {
            const resp = await fetch(asset, { cache: 'reload' });
            if (!resp.ok) return;
            const ct = (resp.headers.get('content-type') || '').toLowerCase();
            if (asset !== ADMIN_SCOPE && !asset.endsWith('.html') && ct.includes('text/html')) {
              return;
            }
            await cache.put(asset, resp);
          })
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key !== CACHE_NAME &&
                (key.startsWith(CACHE_PREFIX) || key.startsWith(LEGACY_CACHE_PREFIX))
            )
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
      .then(() =>
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
          clients.forEach((client) => {
            try {
              if (new URL(client.url).pathname.startsWith('/admin/')) {
                client.postMessage({ type: 'VORTEX_SW_ACTIVATED', appMode: 'admin', buildId: BUILD_ID });
              }
            } catch {
              // Ignore disconnected window clients
            }
          });
        })
      )
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function isContentHashedAsset(pathname) {
  return pathname.includes('/assets/') && /-[a-zA-Z0-9_-]{8,}\.(?:js|css|woff2?)$/i.test(pathname);
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept service workers, API routes, user app paths, auth helpers, or dev modules.
  if (
    url.pathname === '/admin/sw.js' ||
    url.pathname === '/app/sw.js' ||
    url.pathname === '/sw.js' ||
    url.pathname.startsWith('/app/') ||
    url.pathname === '/app' ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/storage/') ||
    url.pathname.startsWith('/__/') ||
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/node_modules/') ||
    /\.(?:apk|apks|xapk|aab|zip|bin)$/i.test(url.pathname) ||
    (url.pathname.startsWith('/src/') && !url.pathname.startsWith('/src/assets/'))
  ) {
    return;
  }

  // Network-first for Admin PWA navigations strictly inside /admin/
  if (request.mode === 'navigate') {
    if (!url.pathname.startsWith(ADMIN_SCOPE) && url.pathname !== '/admin') {
      return;
    }
    event.respondWith(
      fetch(request)
        .then((response) => {
          const ct = (response.headers.get('content-type') || '').toLowerCase();
          if (
            response.ok &&
            response.type === 'basic' &&
            ct.includes('text/html') &&
            (url.pathname === ADMIN_SCOPE || url.pathname === '/admin/index.html')
          ) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(ADMIN_SCOPE, copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const exact = await caches.match(request);
          if (exact) return exact;
          const shell = await caches.match(ADMIN_SCOPE);
          if (shell) return shell;
          return new Response(
            '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vortex Admin — Offline</title></head><body style="background:#0D0F13;color:#F3F4F6;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center"><div><h2>Admin Connection Unavailable</h2><p style="color:#9CA3AF">Please check your internet connection and reload.</p><button onclick="location.reload()" style="background:#10B981;color:#0D0F13;border:none;padding:10px 20px;border-radius:10px;font-weight:700;cursor:pointer">Retry</button></div></body></html>',
            {
              status: 503,
              statusText: 'Service Unavailable',
              headers: { 'Content-Type': 'text/html; charset=utf-8' },
            }
          );
        })
    );
    return;
  }

  if (isContentHashedAsset(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) {
          cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      })
    );
    return;
  }

  const isStaticAsset = /\.(?:svg|png|jpg|jpeg|webp|gif|ico|woff2?|webmanifest)$/i.test(
    url.pathname
  );
  if (isStaticAsset) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          const cached = await cache.match(request);
          if (cached) return cached;
          return new Response('', { status: 504, statusText: 'Offline' });
        })
    );
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = event.notification.data && event.notification.data.url;
  const targetUrl =
    typeof rawUrl === 'string' && rawUrl.startsWith('/admin/') ? rawUrl : ADMIN_SCOPE;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client && new URL(client.url).pathname.startsWith('/admin/')) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
