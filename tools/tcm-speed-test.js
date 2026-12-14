#!/usr/bin/env node
'use strict';
const assert = require('assert');
const idb = require('fake-indexeddb/lib/fakeIndexedDB');
const Speed = require('../dashboard/lib/speed.js');
const Torn = require('../dashboard/lib/torn.js');
const Cache = require('../dashboard/lib/cache.js');
const Auto = require('../dashboard/lib/autosync.js');

const fallback = Speed.rates(undefined);
assert.strictEqual(fallback.maxPerMin, 60, 'script default is 60 calls/minute');
assert.strictEqual(fallback.verifyPerMin, 15);
assert.strictEqual(fallback.catchUpGapMs, 1000);
assert.strictEqual(fallback.verifyGapMs, 4000);
assert.strictEqual(Speed.rates(80).maxPerMin, 80);
assert.strictEqual(Speed.rates(80).verifyPerMin, 20);
assert.strictEqual(Speed.rates(200).maxPerMin, 100);
assert.strictEqual(Speed.rates(200).verifyPerMin, 25);
assert.ok(Speed.rates(100).maxPerMin <= 100);
assert.strictEqual(Speed.rates(100).verifyGapMs, Math.round(60000 / 25));

const budget = Torn.createBudget({ limit: 60 });
budget.setLimit(500);
assert.strictEqual(budget.limit(), 100, 'the budget cannot exceed 100 a minute');
for (let i = 0; i < 100; i++) assert.strictEqual(budget.take(5000), 0);
assert.ok(budget.waitMs(5000) > 0);

assert.strictEqual(Speed.phase(Speed.fresh(), 1000), 'catchup');
assert.strictEqual(Speed.nextJob(Speed.fresh(), 1000).reason, 'full');

const rows = [{ id: 'a', ts: 10, empId: '1', man: 1, int: 0, end: 0 }];
let book = Speed.noteFetched(Speed.fresh(), 0, 100, rows, 't1');
assert.strictEqual(Speed.phase(book, 100), 'verify');
const check = Speed.nextJob(book, 100);
assert.strictEqual(check.phase, 'verify');
const matched = Speed.verify(book, check.rangeId, rows, 't2');
assert.strictEqual(matched.matched, true);
assert.strictEqual(matched.book.ranges[0].state, 'verified');
assert.strictEqual(matched.book.ranges[0].method, 're-fetch-match');
assert.strictEqual(Speed.phase(matched.book, 100), 'idle');
assert.strictEqual(Speed.nextJob(matched.book, 100), null);
assert.strictEqual(Speed.nextJob(matched.book, 100, { force: true }).phase, 'verify');
assert.strictEqual(Speed.nextJob(matched.book, 500).reason, 'incremental');
assert.strictEqual(Speed.nextJob(matched.book, 500).from, 100, 'verified time is not fetched again');

const changed = Speed.verify(book, book.ranges[0].id, rows.concat([{ id: 'b', ts: 20, empId: '1', man: 0, int: 1, end: 0 }]), 't3');
assert.strictEqual(changed.matched, false);
assert.strictEqual(changed.book.ranges[0].state, 'dirty');
assert.strictEqual(changed.book.discrepancies.length, 1);
assert.ok(changed.book.discrepancies[0].added.indexOf('b') >= 0);
const life = { a: rows[0] };
changed.added.forEach(r => { life[r.id] = r; });
assert.ok(life.a && life.b, 'a mismatch merges by id and does not drop the old row');

let gappy = Speed.noteFetched(Speed.fresh(), 0, 50, [], 't');
gappy = Speed.noteFetched(gappy, 80, 100, [], 't');
const gap = Speed.catchUpJobs(gappy, 100).find(j => j.reason === 'gap' && j.from === 50);
assert.ok(gap && gap.to === 80);

const slowed = Speed.noteRateLimit(book, 1000, 1000);
assert.ok(slowed.throttledUntil >= 6000);
assert.strictEqual(Speed.paceFor(slowed, 2000, 60).gapMs, 4000);
assert.strictEqual(Speed.paceFor(slowed, 2000, 60).throttled, true);
assert.strictEqual(Speed.paceFor(matched.book, 100000, 60).phase, 'idle');

assert.strictEqual(Speed.rates(30).maxPerMin, 30);
assert.strictEqual(Speed.rates(30).verifyPerMin, 7.5);
assert.strictEqual(Speed.rates(30).verifyGapMs, 8000);
const frac = Torn.createBudget({ limit: 7.5 });
for (let i = 0; i < 7; i++) assert.strictEqual(frac.take(9000), 0);
assert.strictEqual(frac.take(9000), 0, '7.5/min still allows the eighth call');
assert.ok(frac.waitMs(9000) > 0, 'a ninth call in the same minute waits');

const resumed = Speed.noteInterrupted(book, { from: 0, to: 100 }, { oldest: 40, cursorTo: 40, nanostamp: 'n', rows: rows, when: 't' });
assert.strictEqual(resumed.open.nanostamp, 'n');
assert.ok(resumed.open);

const wide = { ranges: [{ id: '0:1797251898', from: 0, to: 1797251898, state: 'fetched', hash: 'x', count: 896 }], historyDone: false, newest: 1797251898, discrepancies: [] };
const clamped = Speed.clampLeadingEmpty(wide, [{ id: 'L1', ts: 1700000000 }]);
assert.strictEqual(clamped.ranges[0].from, 1700000000);
assert.strictEqual(clamped.historyDone, true);
assert.ok(!Speed.catchUpJobs(clamped, 1797251898).some(j => j.from === 0 && j.to === 1700000000));

const peer = Speed.acceptPeer(book, { from: book.ranges[0].from, to: book.ranges[0].to, state: 'verified', hash: book.ranges[0].hash, verifiedAt: 't4' });
assert.strictEqual(peer.ranges[0].state, 'verified');
assert.strictEqual(peer.ranges[0].method, 'peer-hash');
const other = Speed.acceptPeer(book, { from: book.ranges[0].from, to: book.ranges[0].to, state: 'verified', hash: 'nope' });
assert.strictEqual(other.ranges[0].state, 'fetched');
const foreign = Speed.mergeClaims(book, { 'tcm-verify-x.json': { schema: 2, kind: 'verify', ownerId: '9', ranges: [{ from: book.ranges[0].from, to: book.ranges[0].to, state: 'verified', hash: book.ranges[0].hash }] } }, '4');
assert.strictEqual(foreign.ranges[0].state, 'fetched', 'another key owner does not verify this log');

(async () => {
    let limited = 0;
    let calls = 0;
    const client = Torn.create({
        minGapMs: 0,
        onLimited: function () { limited += 1; },
        fetch: async () => {
            calls += 1;
            if (calls === 1) return { ok: true, status: 200, json: async () => ({ error: { code: 5, error: 'rate' } }) };
            return { ok: true, status: 200, json: async () => ({ ok: 1 }) };
        }
    });
    const data = await client.call('https://api.torn.com/user/?selections=basic&key=AbCdEfGhIjKlMnOp');
    assert.strictEqual(data.ok, 1);
    assert.strictEqual(limited, 1, 'code 5 backs off immediately');
    client.setPace(100, 250);
    assert.strictEqual(client.budget.limit(), 100);

    const name = 'tcm-speed-' + Date.now();
    const cache = Cache.create({ indexedDB: idb, name: name });
    await cache.save({ speed: matched.book, life: { a: rows[0] } });
    const again = Cache.create({ indexedDB: idb, name: name });
    const loaded = await again.load();
    assert.strictEqual(loaded.speed.ranges[0].state, 'verified');
    assert.strictEqual(loaded.life.a.id, 'a');

    const shared = { held: false };
    const locks = {
        request: function (n, options, cb) {
            if (shared.held && options && options.ifAvailable) return Promise.resolve(cb(null));
            shared.held = true;
            return Promise.resolve(cb({})).finally(function () { shared.held = false; });
        }
    };
    let planned = 0;
    const leader = Auto.create({ locks: locks, run: function () { planned += 1; return new Promise(function (r) { setTimeout(r, 20); }); } });
    const follower = Auto.create({ locks: locks, run: function () { planned += Speed.nextJob(matched.book, 100, { force: true }) ? 1 : 0; } });
    const both = await Promise.all([leader.once('open', true), follower.once('open', true)]);
    assert.strictEqual(planned, 1);
    assert.ok(both.some(row => row.kind === 'peer'));
    console.log('speed: phases, 60/min and 25%, code 5, verify, cache, lock');
    process.exit(0);
})().catch(function (err) { console.error(err); process.exit(1); });
