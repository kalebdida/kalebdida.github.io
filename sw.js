// Makes repeat visits fast on slow connections.
// Files with a content hash in their name (JS, CSS), fonts and photos never change, so they come from
// the cache first. Pages always try the network first, so a new deploy shows up right away.
const CACHE = 'kal-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const path = url.pathname;
  // other projects living under this domain (/delivered/, /twosonec/ ...) manage themselves
  if (/^\/(delivered|twosonec|pythonlearn|habeshamom)\//.test(path)) return;

  if (/^\/(assets|fonts|uploads)\//.test(path)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(request);
      if (hit) return hit;
      const response = await fetch(request);
      if (response.ok) cache.put(request, response.clone());
      return response;
    })());
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
      } catch {
        return (await cache.match(request)) || (await cache.match('/')) || Response.error();
      }
    })());
  }
});
