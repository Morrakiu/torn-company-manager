#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..', 'dashboard');
const html = '<!doctype html><html><body><header class="top"><nav id="nav"></nav><span id="sync-pill" class="pill"></span></header><main id="main"></main></body></html>';
const dom = new JSDOM(html, { url: 'https://morrakiu.github.io/torn-company-manager/dashboard/index.html#sync', runScripts: 'outside-only' });
const window = dom.window;
window.indexedDB = require('fake-indexeddb/lib/fakeIndexedDB');
window.IDBKeyRange = require('fake-indexeddb/lib/FDBKeyRange');
const life = {};
for (let i = 0; i < 896; i++) life['L' + i] = { id: 'L' + i, empId: '9', name: 'Pat', ts: 1700000000 + i, man: 1, int: 0, end: 0 };
window.localStorage.setItem('tcmDash.apiKey', 'AbCdEfGhIjKlMnOp');
window.localStorage.setItem('tcmDash.ghToken', 'ghp_exampletoken');
window.localStorage.setItem('tcmDash.gistId', 'gist123');
window.localStorage.setItem('tcmDash.flat', JSON.stringify({ 'set/apiRateLimit': 30 }));
window.localStorage.setItem('tcmDash.life', JSON.stringify(life));
window.localStorage.setItem('tcmDash.coverage', JSON.stringify({ ranges: [{ from: 0, to: 1797251898 }], historyDone: true, newest: 1797251898 }));
let logPages = 0;
const calls = [];
window.fetch = async (url) => {
    const u = String(url);
    calls.push(u);
    const body = (data) => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) });
    if (u.indexOf('api.github.com') >= 0 && u.indexOf('/commits') >= 0) return body([{ version: 'rev-1' }]);
    if (u.indexOf('api.github.com/gists/') >= 0) {
        return body({ updated_at: 't', files: { 'tcm-j-remote.json': { content: JSON.stringify({ schema: 2, deviceId: 'remote1', lamport: 1, seq: 1, seen: {}, ops: [] }), size: 80, truncated: false } } });
    }
    if (u.indexOf('api.torn.com/company') >= 0) return body({ company: { name: 'Shop', rating: 5 }, company_employees: {} });
    if (u.indexOf('selections=basic') >= 0) return body({ player_id: 10, name: 'Ada' });
    if (u.indexOf('selections=profile') >= 0) return body({ name: 'Pat' });
    if (u.indexOf('log=6263') >= 0) {
        logPages += 1;
        const page = [];
        const count = logPages === 1 ? 100 : 1;
        for (let i = 0; i < count; i++) {
            page.push({ id: 'N' + logPages + '-' + i, timestamp: 1797200000 + i, data: { receiver: '9', receiver_name: 'Pat', working_stats_received: '1,0,0' } });
        }
        const links = logPages === 1 ? { prev: 'https://api.torn.com/v2/user/log?log=6263&to=1797100000' } : {};
        return body({ log: page, _metadata: { links: links } });
    }
    return body({});
};
['journal.js', 'repair.js', 'life.js', 'torn.js', 'sync.js', 'coverage.js', 'cache.js', 'autosync.js', 'speed.js', 'usage.js', 'contracts.js', 'update.js', 'app.js'].forEach(name => {
    const file = name === 'app.js' ? path.join(root, name) : path.join(root, 'lib', name);
    window.eval(fs.readFileSync(file, 'utf8'));
});

function text() { return window.document.getElementById('main').textContent; }

(async () => {
    const started = Date.now();
    while (Date.now() - started < 20000) {
        if (window.document.getElementById('reverify') && window.document.getElementById('sync-pill').textContent.indexOf('Syncing') < 0) break;
        await new Promise(r => setTimeout(r, 200));
    }
    assert.ok(text().indexOf('Assignment to constant variable') < 0, text());
    assert.ok(text().indexOf('30 calls/minute') >= 0);
    assert.ok(text().indexOf('7.5/min') >= 0);
    assert.ok(text().indexOf('Coverage 0–') < 0 && text().indexOf('Coverage 0-') < 0, text());
    const before = text();
    window.document.getElementById('reverify').click();
    const until = Date.now() + 15000;
    while (Date.now() < until) {
        await new Promise(r => setTimeout(r, 250));
        if (text().indexOf('Assignment to constant variable') >= 0) break;
        if (window.document.getElementById('sync-pill').textContent.indexOf('Syncing') < 0 && text() !== before) break;
    }
    assert.ok(text().indexOf('Assignment to constant variable') < 0, text());
    assert.ok(calls.some(u => u.indexOf('api.torn.com') >= 0));
    assert.ok(!calls.some(u => u.indexOf('www.torn.com') >= 0));
    console.log('dashboard browser: sync and re-verify survive rate 30 and a paged log');
    process.exit(0);
})().catch(err => { console.error(err); console.error(window.document.getElementById('main') && window.document.getElementById('main').textContent); process.exit(1); });
