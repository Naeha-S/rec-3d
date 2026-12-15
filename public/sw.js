const CACHE_NAME = 'rec-campus-run-v5';
const CORE_ASSETS = ['./', './campus.json', './favicon.svg'];
const OPTIONAL_CHARACTER_ASSETS = ['./characters/student-f.glb', './characters/student-m.glb'];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(CORE_ASSETS);
      // Character files are optional during development. Cache whichever GLBs
      // are present without allowing a missing model to fail SW installation.
      await Promise.all(OPTIONAL_CHARACTER_ASSETS.map(async (path) => {
        try {
          const request = new Request(new URL(path, self.registration.scope));
          const response = await fetch(request);
          if (response.ok) await cache.put(request, response);
        } catch {
          // Offline, absent, or not yet generated: RunnerAvatar uses primitives.
        }
      }));
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  // Keep entry HTML fresh after deployments; a stale index can reference removed JS chunks.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.ok && response.type === 'basic') {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      const networkFetch = fetch(event.request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
