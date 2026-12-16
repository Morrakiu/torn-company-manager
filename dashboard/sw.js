/* App shell only. Torn and GitHub requests are not intercepted.
   Network-first so a new deploy replaces a cached broken build. */
const CACHE = 'tcm-shell-11.2.10';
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
    './lib/speed.js',
    './lib/usage.js',
    './lib/contracts.js'
];
self.addEventListener('install', function (event) {
    event.waitUntil(caches.open(CACHE).then(function (cache) { return cache.addAll(SHELL); }));
    self.skipWaiting();
});
self.addEventListener('activate', function (event) {
    event.waitUntil(caches.keys().then(function (keys) {
        return Promise.all(keys.filter(function (key) { return key !== CACHE; }).map(function (key) { return caches.delete(key); }));
    }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (event) {
    const url = new URL(event.request.url);
    if (url.host !== self.location.host) return;
    if (event.request.method !== 'GET') return;
    event.respondWith(fetch(event.request).then(function (res) {
        const copy = res.clone();
        caches.open(CACHE).then(function (cache) { cache.put(event.request, copy); });
        return res;
    }).catch(function () {
        return caches.match(event.request).then(function (hit) { return hit || caches.match('./index.html'); });
    }));
});
