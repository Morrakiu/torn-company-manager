#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const Auto = require('../dashboard/lib/autosync.js');
const Torn = require('../dashboard/lib/torn.js');
const J = require('../dashboard/lib/journal.js');
const Repair = require('../dashboard/lib/repair.js');

const budget = Torn.createBudget({ limit: 40, windowMs: 60000 });
for (let i = 0; i < 40; i++) assert.strictEqual(budget.take(1000), 0);
assert.ok(budget.waitMs(1000) > 0);
assert.ok(budget.waitMs(1000 + 60000) === 0);
assert.strictEqual(budget.limit(), 40);
assert.ok(budget.limit() < 100);

function locks() {
    let held = false;
    return {
        request: function (name, options, cb) {
            if (held && options && options.ifAvailable) return Promise.resolve(cb(null));
            held = true;
            return Promise.resolve(cb({})).finally(function () { held = false; });
        }
    };
}
(async () => {
    const shared = locks();
    let runs = 0;
    const leader = Auto.create({
        locks: shared,
        run: function () { runs += 1; return new Promise(function (resolve) { setTimeout(resolve, 30); }); }
    });
    const follower = Auto.create({
        locks: shared,
        run: function () { runs += 1; return Promise.resolve(); }
    });
    const both = await Promise.all([leader.once('open', true), follower.once('open', true)]);
    assert.strictEqual(runs, 1, 'only one tab syncs');
    assert.ok(both.some(row => row.kind === 'peer'));
    assert.ok(both.some(row => row.kind === 'synced'));

    let now = 0;
    let calls = 0;
    const clocked = Auto.create({
        now: function () { return now; },
        setTimeout: function () { return 1; },
        clearTimeout: function () {},
        visible: function () { return true; },
        online: function () { return true; },
        intervalMs: function () { return 180000; },
        run: function () {
            calls += 1;
            if (calls === 1) throw { code: 5, message: 'rate' };
        }
    });
    await clocked.once('open').catch(function () {});
    assert.strictEqual(calls, 1);
    const waiting = await clocked.once('interval');
    assert.strictEqual(waiting.kind, 'backoff');
    assert.strictEqual(calls, 1);
    now = clocked.state().backoffUntil + 1;
    await clocked.once('interval');
    assert.strictEqual(calls, 2);
    const net = Auto.create({
        now: function () { return 0; },
        setTimeout: function () { return 1; },
        clearTimeout: function () {},
        run: function () { throw { code: -2, message: 'offline' }; }
    });
    await net.once('open').catch(function () {});
    assert.ok(net.state().backoffUntil > 0);

    let visible = true;
    let online = true;
    const reasons = [];
    let armed = null;
    const triggers = Auto.create({
        setTimeout: function (fn, ms) { armed = { fn: fn, ms: ms }; return 1; },
        clearTimeout: function () { armed = null; },
        visible: function () { return visible; },
        online: function () { return online; },
        intervalMs: function () { return 180000; },
        run: function (reason) { reasons.push(reason); }
    });
    await triggers.once('open');
    await triggers.once('focus');
    online = false;
    assert.strictEqual((await triggers.once('online')).kind, 'offline');
    online = true;
    visible = false;
    assert.strictEqual((await triggers.once('visible')).kind, 'paused');
    triggers.arm();
    assert.strictEqual(armed, null, 'a hidden tab does not schedule the interval');
    visible = true;
    triggers.arm();
    assert.strictEqual(armed.ms, 180000);
    await armed.fn();
    assert.ok(reasons.indexOf('interval') >= 0);
    assert.deepStrictEqual(reasons.filter(r => r === 'open' || r === 'focus'), ['open', 'focus']);

    let queued = 0;
    const edits = Auto.create({
        setTimeout: function (fn) { queued += 1; fn(); return queued; },
        clearTimeout: function () { queued = Math.max(0, queued - 1); },
        run: function (reason) { reasons.push(reason); }
    });
    edits.schedulePush();
    await new Promise(function (r) { setTimeout(r, 0); });
    assert.ok(reasons.indexOf('edit') >= 0);

    const full = { 'log/100/L1': { name: 'JT100', _logId: 'L1', ts: 1 } };
    const pushed = [];
    const safe = Auto.create({
        run: function () { pushed.push(Repair.localEdits(J, full, {})); }
    });
    await safe.once('open', true);
    assert.strictEqual(pushed[0].length, 0, 'auto-sync with an empty local copy does not delete');

    const sw = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'sw.js'), 'utf8');
    assert.ok(sw.indexOf('url.host !== self.location.host') >= 0);
    assert.ok(sw.indexOf('api.torn.com') < 0);
    assert.ok(sw.indexOf('www.torn.com') < 0);
    console.log('autosync: triggers, lock, backoff, budget, offline, no-delete');
    process.exit(0);
})().catch(function (err) { console.error(err); process.exit(1); });
