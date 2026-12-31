const CACHE_NAME = 'vigilxpress-business-shell-v1';
const SCOPE_URL = self.registration.scope;
const OFFLINE_URL = new URL('offline.html', SCOPE_URL).toString();
const PRECACHE_URLS = [OFFLINE_URL, '/merchant/icons/apple-touch-icon.png', '/merchant/icons/icon-192.png', '/merchant/icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((name) => name.startsWith('vigilxpress-business-shell-') && name !== CACHE_NAME).map((name) => caches.delete(name)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_URL)));
    return;
  }
  const isStaticAsset = url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/assets/') || /\.(?:css|js|woff2?|png|jpe?g|webp|svg|ico)$/i.test(url.pathname);
  if (!isStaticAsset) return;
  event.respondWith(caches.match(request).then((cached) => {
    const network = fetch(request).then((response) => {
      if (response.ok && response.type === 'basic') {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
      }
      return response;
    });
    return cached || network;
  }));
});
