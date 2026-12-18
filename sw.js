/**
 * HIGH PERFORMANCE TENNIS & PADEL — SERVICE WORKER (v5)
 * Split-Asset App Shell Caching + Offline Navigation Fallback
 */

const CACHE_NAME = 'high-perf-v5';

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',/**
 * HIGH PERFORMANCE TENNIS & PADEL — SERVICE WORKER (v5)
 * Split-Asset App Shell Caching + Offline Navigation Fallback
 */

const CACHE_NAME = 'high-perf-v5';

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.json'
];

const EXTERNAL_ASSETS = [
  'https://misse-a.github.io/high-performance/mainlogo.svg',
  'https://misse-a.github.io/high-performance/favicon.png',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      try {
        await cache.addAll(APP_SHELL_ASSETS);
      } catch (e) {
        // Fallback individual caching if running from a sub-path without './'
        await Promise.allSettled(APP_SHELL_ASSETS.map((url) => cache.add(url)));
      }
      await Promise.allSettled(EXTERNAL_ASSETS.map((url) => cache.add(url)));
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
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

  const url = new URL(request.url);

  // Bypass service worker cache for live Google Apps Script endpoints
  if (
    url.hostname.includes('script.google.com') ||
    url.hostname.includes('script.googleusercontent.com')
  ) {
    return;
  }

  // HTML page navigations: Network-first, falling back to cached index.html (supports ?tab= shortcuts offline)
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((networkRes) => {
          if (networkRes && networkRes.ok) {
            const clone = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', clone)).catch(() => {});
          }
          return networkRes;
        })
        .catch(async () => {
          const cachedExact = await caches.match(request);
          if (cachedExact) return cachedExact;
          return (await caches.match('./index.html')) || (await caches.match('./'));
        })
    );
    return;
  }

  // Static brand assets, fonts, and CDN libraries: Stale-While-Revalidate for fast mobile startup
  const isStaticExternal =
    url.hostname.includes('misse-a.github.io') ||
    url.hostname.includes('fonts.gstatic.com') ||
    url.hostname.includes('fonts.googleapis.com') ||
    url.hostname.includes('cdnjs.cloudflare.com');

  if (isStaticExternal) {
    event.respondWith(
      caches.match(request).then((cachedRes) => {
        const networkFetch = fetch(request)
          .then((networkRes) => {
            if (networkRes && (networkRes.ok || networkRes.type === 'opaque')) {
              const clone = networkRes.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, clone)).catch(() => {});
            }
            return networkRes;
          })
          .catch(() => cachedRes);

        return cachedRes || networkFetch;
      })
    );
    return;
  }

  // Local app shell files (styles.css, app.js, manifest.json): Network-first with cache fallback
  event.respondWith(
    fetch(request)
      .then((networkRes) => {
        if (networkRes && networkRes.ok) {
          const clone = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone)).catch(() => {});
        }
        return networkRes;
      })
      .catch(() => caches.match(request))
  );
});
  './app.js',
  './manifest.json'
];

const EXTERNAL_ASSETS = [
  'https://misse-a.github.io/high-performance/mainlogo.svg',
  'https://misse-a.github.io/high-performance/favicon.png',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      try {
        await cache.addAll(APP_SHELL_ASSETS);
      } catch (e) {
        // Fallback individual caching if running from a sub-path without './'
        await Promise.allSettled(APP_SHELL_ASSETS.map((url) => cache.add(url)));
      }
      await Promise.allSettled(EXTERNAL_ASSETS.map((url) => cache.add(url)));
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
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

  const url = new URL(request.url);

  // Bypass service worker cache for live Google Apps Script endpoints
  if (
    url.hostname.includes('script.google.com') ||
    url.hostname.includes('script.googleusercontent.com')
  ) {
    return;
  }

  // HTML page navigations: Network-first, falling back to cached index.html (supports ?tab= shortcuts offline)
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((networkRes) => {
          if (networkRes && networkRes.ok) {
            const clone = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', clone)).catch(() => {});
          }
          return networkRes;
        })
        .catch(async () => {
          const cachedExact = await caches.match(request);
          if (cachedExact) return cachedExact;
          return (await caches.match('./index.html')) || (await caches.match('./'));
        })
    );
    return;
  }

  // Static brand assets, fonts, and CDN libraries: Stale-While-Revalidate for fast mobile startup
  const isStaticExternal =
    url.hostname.includes('misse-a.github.io') ||
    url.hostname.includes('fonts.gstatic.com') ||
    url.hostname.includes('fonts.googleapis.com') ||
    url.hostname.includes('cdnjs.cloudflare.com');

  if (isStaticExternal) {
    event.respondWith(
      caches.match(request).then((cachedRes) => {
        const networkFetch = fetch(request)
          .then((networkRes) => {
            if (networkRes && (networkRes.ok || networkRes.type === 'opaque')) {
              const clone = networkRes.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, clone)).catch(() => {});
            }
            return networkRes;
          })
          .catch(() => cachedRes);

        return cachedRes || networkFetch;
      })
    );
    return;
  }

  // Local app shell files (styles.css, app.js, manifest.json): Network-first with cache fallback
  event.respondWith(
    fetch(request)
      .then((networkRes) => {
        if (networkRes && networkRes.ok) {
          const clone = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone)).catch(() => {});
        }
        return networkRes;
      })
      .catch(() => caches.match(request))
  );
});
