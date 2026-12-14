#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { JSDOM } = require('jsdom');
const J = require('../dashboard/lib/journal.js');
const Life = require('../dashboard/lib/life.js');
const Torn = require('../dashboard/lib/torn.js');
const Sync = require('../dashboard/lib/sync.js');

const src = fs.readFileSync(path.join(__dirname, '..', 'Torn_Company_Manager.user.js'), 'utf8');
const body = src.replace(/^\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==\s*/, '');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://www.torn.com/companies.php', runScripts: 'outside-only' });
const window = dom.window;
const store = {};
window.GM_getValue = (k, d) => (k in store ? store[k] : d);
window.GM_setValue = (k, v) => { store[k] = v; };
window.GM_deleteValue = (k) => { delete store[k]; };
window.GM_listValues = () => Object.keys(store);
window.GM_addStyle = () => {};
window.GM_setClipboard = () => {};
window.GM_xmlhttpRequest = () => {};
window.requestIdleCallback = (cb) => setTimeout(() => cb({ timeRemaining: () => 50 }), 0);
const hooks = {};
window.__TCM_TEST_HOOKS = hooks;
window.eval(body);
const S = hooks.GistJournal;

function sameFold(label, bases, journals) {
    const a = S.fold(bases, journals);
    const b = J.fold(bases, journals);
    assert.strictEqual(J.canon(a.flat), J.canon(b.flat), label + ' flat');
    assert.strictEqual(a.conflicts.length, b.conflicts.length, label + ' conflicts');
}

const devA = 'aaaa1111';
const devB = 'bbbb2222';
let a = S.emptyJournal(devA);
let b = S.emptyJournal(devB);
let da = J.emptyJournal(devA);
let db = J.emptyJournal(devB);
a = S.append(a, [{ path: 'set/theme', op: 'set', value: 'dark' }]);
da = J.append(da, [{ path: 'set/theme', op: 'set', value: 'dark' }]);
b = S.append(b, [{ path: 'sale/c1/f/preferredStat', op: 'set', value: 'man' }]);
db = J.append(db, [{ path: 'sale/c1/f/preferredStat', op: 'set', value: 'man' }]);
sameFold('independent edits', [], [a, b]);

a = S.observe(a, [b]);
da = J.observe(da, [db]);
b = S.observe(b, [a]);
db = J.observe(db, [da]);
a = S.append(a, [{ path: 'sale/c1/f/preferredStat', op: 'set', value: 'end' }]);
da = J.append(da, [{ path: 'sale/c1/f/preferredStat', op: 'set', value: 'end' }]);
const folded = S.fold([], [a, b]);
sameFold('causal edit wins', [], [a, b]);
assert.strictEqual(folded.flat['sale/c1/f/preferredStat'], 'end');

let a2 = S.emptyJournal(devA);
let b2 = S.emptyJournal(devB);
a2 = S.append(a2, [{ path: 'set/theme', op: 'set', value: 'dark' }]);
b2 = S.append(b2, [{ path: 'set/theme', op: 'set', value: 'light' }]);
const race = S.fold([], [a2, b2]);
sameFold('concurrent theme', [], [a2, b2]);
assert.ok(race.conflicts.length >= 1, 'concurrent edits are listed');

let tomb = S.emptyJournal(devA);
tomb = S.append(tomb, [{ path: 'rot/ex/9', op: 'set', value: 1 }]);
tomb = S.append(tomb, [{ path: 'rot/ex/9', op: 'del' }]);
const afterTomb = S.fold([], [tomb]);
sameFold('tombstone', [], [tomb]);
assert.ok(!Object.prototype.hasOwnProperty.call(afterTomb.flat, 'rot/ex/9'), 'delete removes the field');

const page = {
    log: { a: { id: 'a', timestamp: 100, data: { receiver: '5', receiver_name: 'JT100', working_stats_received: '10,0,0', company: '9' } } },
    _metadata: { nanostamp: 'nano-2', links: { prev: 'https://api.torn.com/v2/user/log?log=6263&nanostamp=nano-2' } }
};
const scriptNext = hooks.planTrainingLogPage(page, { toTs: 200, nanostamp: '', fromTs: 1, entryCount: 100, oldest: 100, oldestCount: 1, pageSize: 100 });
const dashNext = Life.nextPage(page, { toTs: 200, nanostamp: '', fromTs: 1, entryCount: 100, oldest: 100, oldestCount: 1, pageSize: 100 });
assert.strictEqual(dashNext && dashNext.nanostamp, scriptNext && scriptNext.nanostamp);
assert.strictEqual(dashNext && dashNext.toTs, scriptNext && scriptNext.toTs);

const lifeStore = {};
Life.ingest(lifeStore, Life.listEntries(page));
Life.ingest(lifeStore, Life.listEntries(page));
assert.strictEqual(Object.keys(lifeStore).length, 1, 'duplicate log id counts once');
const agg = Life.aggregate(lifeStore, { currentIds: {} });
assert.strictEqual(agg.total, 1);
assert.strictEqual(agg.players[0].man, 10);
assert.strictEqual(agg.players[0].former, true);
const ranged = Life.aggregate(lifeStore, { from: '1970-01-02', to: '1970-01-03' });
assert.strictEqual(ranged.total, 0, 'date filter excludes the row');

const shards = Life.shard('dash1234', lifeStore);
assert.ok(shards[0].name.indexOf('tcm-life-') === 0);
assert.ok(JSON.stringify(shards).indexOf('AbCdEfGhIjKlMnOp') === -1);
const merged = Life.mergeFiles({ 'tcm-life-other.json': JSON.stringify(shards[0].body), 'tcm-j-other.json': '{}' });
assert.strictEqual(Object.keys(merged).length, 1);

assert.throws(() => Torn.assertApi('https://www.torn.com/companies.php'), /Blocked/);
assert.strictEqual(Torn.classify({ code: 5 }).kind, 'retry');
assert.strictEqual(Torn.classify({ code: 2 }).kind, 'auth');
assert.strictEqual(Torn.classify({ code: 16 }).kind, 'access');
assert.ok(!Torn.classify({ code: 5 }).message.includes('rejected this API key'));
assert.strictEqual(Sync.scrub('token ghp_secret failed', ['ghp_secret']), 'token [redacted] failed');
assert.throws(() => Sync.assertGithub('https://www.torn.com/companies.php'), /Blocked/);

const flat = S.flatten({ settings: { theme: 'dark', apiKey: 'AbCdEfGhIjKlMnOp' }, trained_log: {} });
assert.ok(!JSON.stringify(flat).includes('AbCdEfGhIjKlMnOp'));

const Repair = require('../dashboard/lib/repair.js');
const jtPath = 'log/' + encodeURIComponent('100') + '/' + encodeURIComponent('L1');
const jtRow = { date: '2020-01-01', ts: 1000, name: 'JT100', _logId: 'L1' };
let writer = S.emptyJournal('writer11');
writer = S.append(writer, [{ path: jtPath, op: 'set', value: jtRow }]);
let wiper = S.emptyJournal('wiper222');
wiper = S.observe(wiper, [writer]);
wiper = S.append(wiper, [{ path: jtPath, op: 'del' }]);
assert.ok(!Object.prototype.hasOwnProperty.call(S.fold([], [writer, wiper]).flat, jtPath), 'a later delete currently hides the train');
const restores = S.suspiciousLogRestores([writer, wiper]);
assert.strictEqual(restores.length, 1);
assert.strictEqual(restores[0].value.name, 'JT100');
assert.strictEqual(Repair.suspiciousLogRestores(J, [writer, wiper]).length, 1);
let ownerDel = S.emptyJournal('writer11');
ownerDel = S.append(ownerDel, [{ path: jtPath, op: 'set', value: jtRow }]);
ownerDel = S.append(ownerDel, [{ path: jtPath, op: 'del' }]);
assert.strictEqual(S.suspiciousLogRestores([ownerDel]).length, 0, 'a device may delete a row it wrote');
const full = S.fold([], [writer]).flat;
assert.ok(J.diff(full, {}).some(op => op.op === 'del'));
assert.strictEqual(Repair.localEdits(J, full, {}).length, 0, 'an empty dashboard must not delete trains');
assert.strictEqual(S.trainCounts(full).find(row => row.name === 'JT100').trains, 1);
const dup = {};
dup['log/100/a'] = { name: 'JT100', _logId: 'L1', ts: 1 };
dup['log/100/b'] = { name: 'JT100', _logId: 'L1', ts: 2 };
dup['log/100/c'] = { name: 'JT100', _logId: 'L2', ts: 3 };
assert.strictEqual(Repair.trainCounts(dup).find(row => row.empId === '100').trains, 2);

console.log('dashboard: journal, lifetime, and hosts');
process.exit(0);
