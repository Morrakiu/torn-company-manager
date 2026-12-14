/* App shell only. Torn and GitHub requests are not intercepted. */
const CACHE = 'tcm-shell-1';
const SHELL = [
    './',
    './index.html',
    './app.css',
    './app.js',
    './manifest.webmanifest',
    './lib/journal.js',
    './lib/repair.js',
    './lib/life.js',
    './lib/torn.js',
    './lib/sync.js',
    './lib/coverage.js',
    './lib/cache.js',
    './lib/autosync.js',
    './lib/speed.js'
];
self.addEventListener('install', function (event) {
    event.waitUntil(caches.open(CACHE).then(function (cache) { return cache.addAll(SHELL); }));
    self.skipWaiting();
});
self.addEventListener('activate', function (event) {
    event.waitUntil(self.clients.claim());
});
self.addEventListener('fetch', function (event) {
    const url = new URL(event.request.url);
    if (url.host !== self.location.host) return;
    if (event.request.method !== 'GET') return;
    event.respondWith(caches.match(event.request).then(function (hit) {
        return hit || fetch(event.request).then(function (res) {
            const copy = res.clone();
            caches.open(CACHE).then(function (cache) { cache.put(event.request, copy); });
            return res;
        }).catch(function () { return caches.match('./index.html'); });
    }));
});
