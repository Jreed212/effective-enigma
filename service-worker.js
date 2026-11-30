const CACHE = 'strength-cycle-rebuild-2';
const SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js';
const ASSETS = ['./', './cycle2-model.js', './cycle2-workout.js', './cycle2-cloud.js', './cycle2-library.js', './cloud.js', './cloud-config.js', './manifest.webmanifest'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('strength-cycle-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  if (request.url === SDK) {
    event.respondWith(caches.open(CACHE).then(async cache => {
      const hit = await cache.match(SDK);
      if (hit) return hit;
      const response = await fetch(request);
      if (response.ok) await cache.put(SDK,response.clone());
      return response;
    }));
    return;
  }
  if (new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(request).catch(() => caches.match(request).then(result => result ||
    (request.mode === 'navigate' ? caches.match('./') : Response.error()))));
});
