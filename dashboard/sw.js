/* App shell. Torn and GitHub are not intercepted.
   index.html, app.js, and lib/*.js are network-first so a new deploy replaces a cached shell. */
importScripts('lib/update.js');
const CACHE = 'tcm-shell-11.2.12';
const SHELL = [
    './',
    './index.html',
    './app.css',
    './app.js',
    './version.json',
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
    './lib/contracts.js',
    './lib/update.js'
];
self.addEventListener('install', function (event) {
    event.waitUntil(caches.open(CACHE).then(function (cache) { return cache.addAll(SHELL); }));
    self.skipWaiting();
});
self.addEventListener('activate', function (event) {
    event.waitUntil(caches.keys().then(function (keys) {
        return Promise.all(keys.filter(function (key) { return key !== CACHE; }).map(function (key) { return caches.delete(key); }));
    }).then(function () { return self.clients.claim(); }).then(function () {
        return self.clients.matchAll({ type: 'window' });
    }).then(function (clients) {
        clients.forEach(function (client) { client.postMessage({ type: 'update', version: '11.2.12' }); });
    }));
});
function store(request, res) {
    if (!res || !res.ok) return;
    const copy = res.clone();
    caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
}
function networkFirst(request) {
    return fetch(request).then(function (res) {
        if (res && res.ok) { store(request, res); return res; }
        return caches.match(request).then(function (hit) { return hit || res; });
    }).catch(function () {
        return caches.match(request).then(function (hit) { return hit || caches.match('./index.html'); });
    });
}
self.addEventListener('fetch', function (event) {
    const url = new URL(event.request.url);
    if (url.host !== self.location.host) return;
    if (event.request.method !== 'GET') return;
    if (self.TCMUpdate.isFreshShell(event.request.url)) {
        event.respondWith(networkFirst(event.request));
        return;
    }
    event.respondWith(caches.match(event.request).then(function (hit) {
        const fresh = fetch(event.request).then(function (res) {
            store(event.request, res);
            return res;
        }).catch(function () { return hit; });
        return hit || fresh;
    }));
});
