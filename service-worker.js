const CACHE = 'strength-cycle-rebuild-10';
const ASSETS = ['./vendor/supabase-2.120.0.js', './', './current.html', './cycle2-model.js?v=8', './cycle2-workout.js?v=10', './cycle2-cloud.js', './cycle2-library.js', './cloud.js', './cloud-config.js', './manifest.webmanifest'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('strength-cycle-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  if (new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(request).catch(() => caches.match(request).then(result => result ||
    (request.mode === 'navigate' ? caches.match('./') : Response.error()))));
});
