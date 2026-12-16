#!/usr/bin/env node
'use strict';
const assert = require('assert');
const Update = require('../dashboard/lib/update.js');

assert.strictEqual(Update.decide('11.2.10', '11.2.10', {}), 'none');
assert.strictEqual(Update.decide('11.2.10', '11.2.11', {}), 'reload');
assert.strictEqual(Update.decide('11.2.10', '11.2.11', { busy: true }), 'banner');
assert.strictEqual(Update.decide('11.2.10', '11.2.11', { reloaded: true }), 'banner');
assert.ok(Update.isFreshShell('https://morrakiu.github.io/torn-company-manager/dashboard/index.html'));
assert.ok(Update.isFreshShell('https://morrakiu.github.io/torn-company-manager/dashboard/app.js'));
assert.ok(Update.isFreshShell('https://morrakiu.github.io/torn-company-manager/dashboard/lib/contracts.js'));
assert.ok(Update.isFreshShell('https://morrakiu.github.io/torn-company-manager/dashboard/version.json'));
assert.ok(!Update.isFreshShell('https://api.torn.com/user/?selections=basic'));

const oldHtml = '<p>No contracts in the synced journal yet</p>';
const newHtml = '<meta name="tcm-dashboard-version" content="11.2.11">';
const page = 'https://morrakiu.github.io/torn-company-manager/dashboard/index.html';
const cache = new Map();
cache.set(page, oldHtml);
function networkFirst(url, network) {
    if (!Update.isFreshShell(url)) return Promise.resolve(cache.get(url) || '');
    return network(url).then(function (body) {
        cache.set(url, body);
        return body;
    }).catch(function () { return cache.get(url) || ''; });
}
networkFirst(page, function () {
    return Promise.resolve(newHtml);
}).then(function (body) {
    assert.strictEqual(body, newHtml);
    assert.ok(body.indexOf('No contracts in the synced journal yet') < 0);
    assert.strictEqual(cache.get(page), newHtml);
    return networkFirst(page, function () { return Promise.reject(new Error('offline')); });
}).then(function (offline) {
    assert.strictEqual(offline, newHtml);
    console.log('update: old shell is replaced from the network, reload waits while saving');
}).catch(function (err) { console.error(err); process.exit(1); });
