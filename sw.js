/**
 * Caches the app shell so the site opens with no signal.
 *
 * The roster CSV is deliberately NOT cached here — js/store.js owns data
 * freshness, and a second cache layer would serve stale rosters behind its back.
 */
const CACHE = 'roster-shell-v1';
const SHELL = [
  './', './index.html', './manifest.webmanifest',
  './js/app.js', './js/views.js', './js/store.js', './js/roster.js',
  './js/days.js', './js/normalise.js', './js/parse.js', './js/snapshot.js',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.hostname.includes('docs.google.com')) return;   // never intercept roster data
  if (event.request.method !== 'GET') return;

  event.respondWith(
    fetch(event.request)
      .then(response => {
        const copy = response.clone();
        caches.open(CACHE).then(cache => cache.put(event.request, copy)).catch(() => {});
        return response;
      })
      .catch(() => caches.match(event.request).then(hit => hit ?? caches.match('./index.html'))),
  );
});
