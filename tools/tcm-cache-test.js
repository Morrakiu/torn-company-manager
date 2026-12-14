#!/usr/bin/env node
'use strict';
const assert = require('assert');
const idb = require('fake-indexeddb/lib/fakeIndexedDB');
const Coverage = require('../dashboard/lib/coverage.js');
const Cache = require('../dashboard/lib/cache.js');
const J = require('../dashboard/lib/journal.js');
const Repair = require('../dashboard/lib/repair.js');
const Sync = require('../dashboard/lib/sync.js');
const Torn = require('../dashboard/lib/torn.js');

const empty = Coverage.planLogJobs(null, 1000, 86400);
assert.strictEqual(empty.length, 1);
assert.strictEqual(empty[0].reason, 'full');
assert.strictEqual(empty[0].from, 0);
assert.strictEqual(empty[0].to, 1000);

let cov = Coverage.noteCoverage(null, { from: 0, to: 2000000 }, { interrupted: false, newest: 2000000 });
assert.strictEqual(cov.historyDone, true);
const inc = Coverage.planLogJobs(cov, 2000100, 86400);
assert.ok(inc.some(job => job.reason === 'incremental' && job.from === 2000000 - 86400 && job.to === 2000100));
assert.ok(!inc.some(job => job.reason === 'full'));

cov = Coverage.noteCoverage(null, { from: 1000, to: 2000 }, { interrupted: true, oldest: 1500, cursorTo: 1500, nanostamp: 'n1' });
assert.ok(cov.open && cov.open.nanostamp === 'n1');
const resume = Coverage.planLogJobs(cov, 2000, 86400);
assert.strictEqual(resume[0].reason, 'resume');
assert.strictEqual(resume[0].nanostamp, 'n1');
assert.ok(resume.some(job => job.reason === 'gap' && job.to === 1500));

const gappy = { ranges: [{ from: 0, to: 100 }, { from: 300, to: 400 }], historyDone: true, newest: 400 };
const gaps = Coverage.planLogJobs(gappy, 400, 10);
assert.ok(gaps.some(job => job.reason === 'gap' && job.from === 100 && job.to === 300));
assert.ok(!gaps.some(job => job.reason === 'incremental'));

(async () => {
    const name = 'tcm-cache-' + Date.now();
    await new Promise((resolve, reject) => {
        const req = idb.open(name, 1);
        req.onupgradeneeded = function () {
            if (!req.result.objectStoreNames.contains('meta')) req.result.createObjectStore('meta');
        };
        req.onsuccess = function () { req.result.close(); resolve(); };
        req.onerror = function () { reject(req.error); };
    });
    const cache = Cache.create({ indexedDB: idb, name: name, storage: { persist: async () => true } });
    const persisted = await cache.persist();
    assert.strictEqual(persisted, true);
    const flat = { 'log/100/L1': { name: 'JT100', _logId: 'L1', ts: 1 } };
    await cache.save({
        life: { L1: { id: 'L1', empId: '100', name: 'JT100', ts: 10, man: 1 } },
        names: { '100': { current: 'JT100', at: 'Old' } },
        flat: flat,
        journal: { schema: 2, deviceId: 'dash', ops: [] },
        company: { company: { name: 'Shop' } },
        snapshots: [{ id: '2026-11-18T00:00:00.000Z', company: { company: { name: 'Shop' } } }],
        coverage: cov,
        files: { 'tcm-j-dash.json': '{"schema":2}' },
        fileMeta: { 'tcm-j-dash.json': { size: 12, hash: 'ab' } },
        revision: 'rev-1'
    });
    const loaded = await cache.load();
    assert.strictEqual(loaded.life.L1.name, 'JT100');
    assert.strictEqual(loaded.names['100'].current, 'JT100');
    assert.strictEqual(loaded.company.company.name, 'Shop');
    assert.strictEqual(loaded.flat['log/100/L1']._logId, 'L1');
    assert.strictEqual(loaded.revision, 'rev-1');
    assert.strictEqual(loaded.snapshots.length, 1);
    const again = Cache.create({ indexedDB: idb, name: name });
    const offline = await again.load();
    assert.strictEqual(offline.life.L1.empId, '100');
    const exported = cache.exportBundle(offline, { includeSecrets: false, secrets: ['AbCdEfGhIjKlMnOp'] });
    assert.ok(!JSON.stringify(exported).includes('AbCdEfGhIjKlMnOp'));
    assert.ok(!JSON.stringify(exported).includes('apiKey'));
    const withSecret = cache.exportBundle({ life: {}, apiKey: 'AbCdEfGhIjKlMnOp' }, { includeSecrets: false, secrets: ['AbCdEfGhIjKlMnOp'] });
    assert.ok(!JSON.stringify(withSecret).includes('AbCdEfGhIjKlMnOp'));
    await cache.clear();
    const cleared = await cache.load();
    assert.deepStrictEqual(cleared.life, {});
    assert.deepStrictEqual(cleared.flat, {});
    assert.strictEqual(Repair.localEdits(J, flat, cleared.flat).length, 0, 'a cleared cache must not delete gist fields');

    const urls = [];
    const client = Sync.create({
        journal: J,
        fetch: async (url) => {
            urls.push(String(url));
            if (String(url).indexOf('/commits') >= 0) return { ok: true, status: 200, text: async () => JSON.stringify([{ version: 'rev-9' }]) };
            if (String(url).indexOf('raw/file') >= 0) return { ok: true, status: 200, text: async () => '{"changed":true}' };
            return {
                ok: true, status: 200,
                text: async () => JSON.stringify({
                    updated_at: 't',
                    files: {
                        'tcm-j-a.json': { content: '{"schema":2}', size: 12, truncated: false },
                        'tcm-life-a.json': { truncated: true, size: 20, raw_url: 'https://gist.githubusercontent.com/raw/file' }
                    }
                })
            };
        }
    });
    const first = await client.readChanged('token', 'gist1', null);
    assert.strictEqual(first.unchanged, false);
    assert.strictEqual(first.revision, 'rev-9');
    assert.ok(urls.some(u => u.indexOf('/commits') >= 0));
    assert.ok(urls.some(u => u.indexOf('/gists/gist1') >= 0 && u.indexOf('/commits') < 0));
    const before = urls.length;
    const second = await client.readChanged('token', 'gist1', { revision: 'rev-9', files: first.files, fileMeta: first.fileMeta });
    assert.strictEqual(second.unchanged, true);
    assert.strictEqual(urls.length, before + 1, 'an unchanged revision does not download the gist body');
    const third = await client.readChanged('token', 'gist1', {
        revision: 'old',
        files: { 'tcm-life-a.json': first.files['tcm-life-a.json'] },
        fileMeta: { 'tcm-life-a.json': { size: 20, hash: 'keep' } }
    });
    assert.ok(!urls.some(u => u.indexOf('raw/file') >= 0 && urls.indexOf(u) > before), 'an unchanged truncated file is not downloaded again');
    assert.strictEqual(third.files['tcm-life-a.json'], first.files['tcm-life-a.json']);

    const calls = [];
    const torn = Torn.create({
        minGapMs: 250,
        fetch: async () => {
            calls.push(1);
            const body = calls.length === 1 ? { error: { code: 5, error: 'rate' } } : { name: 'Now' };
            return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
        }
    });
    const named = await torn.call('https://api.torn.com/user/9?selections=profile&key=AbCdEfGhIjKlMnOp');
    assert.strictEqual(named.name, 'Now');
    assert.ok(calls.length >= 2);
    console.log('cache: incremental, gap, offline, clear');
    process.exit(0);
})().catch(err => { console.error(err); process.exit(1); });
