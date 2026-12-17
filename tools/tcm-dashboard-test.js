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

const contract = {
    id: '1731900000000',
    buyerName: 'Alex',
    buyerEmpId: '100',
    openEnded: true,
    isFree: false,
    freeTrains: 0,
    totalTrains: 0,
    pricePerTrain: 500000,
    dailyReservation: 3,
    startDate: '2026-11-01',
    notes: '',
    payStatus: 'partial',
    prepaidAmount: 23400000,
    payments: [{ id: 'p_20261118', amount: 23400000, date: '2026-11-18', note: 'Initial payment', ts: 1731900000000 }],
    active: true,
    preferredStat: 'man'
};
const contractFlat = S.flatten({
    trained_log: { '100': [{ date: '2026-11-18', ts: 1, name: 'Alex', _logId: 'L9' }] },
    train_sales: [contract],
    settings: { theme: 'dark' },
    rotation: { queue: ['100'], pointer: 0, excluded: [], startDate: '2026-11-01', joinDates: {}, resetDates: {} }
});
function journalFromFlat(deviceId, flat) {
    return S.append(S.emptyJournal(deviceId), Object.keys(flat).sort().map(path => ({ path: path, op: 'set', value: flat[path] })));
}
let contractWriter = journalFromFlat('writer11', contractFlat);
let contractWiper = S.observe(S.emptyJournal('wiper222'), [contractWriter]);
contractWiper = S.append(contractWiper, Object.keys(contractFlat).filter(path => path.indexOf('/p/') < 0).map(path => ({ path: path, op: 'del' })));
const wipedFlat = S.fold([], [contractWriter, contractWiper]).flat;
const payPath = Object.keys(wipedFlat).find(path => path.indexOf('/p/') > 0);
assert.ok(payPath, 'the payment path survives when only other fields were deleted');
assert.strictEqual(wipedFlat[payPath].amount, 23400000);
assert.strictEqual(wipedFlat[payPath].date, '2026-11-18');
assert.ok(!Object.keys(wipedFlat).some(path => path.indexOf('buyerName') >= 0));
assert.ok(!Object.keys(wipedFlat).some(path => path.indexOf('pricePerTrain') >= 0));
assert.ok(!Object.keys(wipedFlat).some(path => path.indexOf('preferredStat') >= 0));
const stub = S.unflatten(wipedFlat).train_sales[0];
assert.strictEqual(hooks.Storage.isOpenEndedContract(stub), true);
assert.strictEqual(stub.payments[0].amount, 23400000);
assert.strictEqual(hooks.Storage.contractPartyLabel(stub, {}), 'Contract ' + stub.id);
assert.ok(hooks.Storage.contractPartyLabel(stub, {}).indexOf('undefined') < 0);
assert.strictEqual(hooks.Storage.contractPartyLabel({ id: '1', buyerName: 'undefined', buyerEmpId: '100' }, { '100': { name: 'Roster' } }), 'Roster');
const contractRestores = S.suspiciousLogRestores([contractWriter, contractWiper]);
assert.ok(contractRestores.some(op => op.path.indexOf('buyerName') >= 0 && op.value === 'Alex'));
assert.ok(contractRestores.some(op => op.path.indexOf('pricePerTrain') >= 0 && op.value === 500000));
assert.ok(contractRestores.some(op => op.path.indexOf('preferredStat') >= 0 && op.value === 'man'));
assert.ok(contractRestores.some(op => op.path.indexOf('totalTrains') >= 0 && op.value === 0));
assert.ok(contractRestores.some(op => op.path.indexOf('isFree') >= 0 && op.value === false));
assert.ok(contractRestores.some(op => op.path.indexOf('notes') >= 0 && op.value === ''));
assert.ok(contractRestores.some(op => op.path.indexOf('log/') === 0));
assert.ok(contractRestores.some(op => op.path.indexOf('set/') === 0 && op.value === 'dark'));
assert.ok(!contractRestores.some(op => op.path === payPath), 'a surviving payment is not rewritten');
const dashRestores = Repair.suspiciousLogRestores(J, [contractWriter, contractWiper]);
assert.strictEqual(dashRestores.length, contractRestores.length);
let healer = S.observe(S.emptyJournal('healer33'), [contractWriter, contractWiper]);
healer = S.append(healer, contractRestores);
const healed = S.unflatten(S.fold([], [contractWriter, contractWiper, healer]).flat);
const healedSale = healed.train_sales[0];
assert.strictEqual(healedSale.buyerName, 'Alex');
assert.strictEqual(healedSale.buyerEmpId, '100');
assert.strictEqual(healedSale.openEnded, true);
assert.strictEqual(healedSale.totalTrains, 0);
assert.strictEqual(healedSale.isFree, false);
assert.strictEqual(healedSale.pricePerTrain, 500000);
assert.strictEqual(healedSale.preferredStat, 'man');
assert.strictEqual(healedSale.dailyReservation, 3);
assert.strictEqual(healedSale.payments.length, 1);
assert.strictEqual(healedSale.payments[0].amount, 23400000);
assert.strictEqual(healedSale.payments[0].date, '2026-11-18');
assert.strictEqual(healed.settings.theme, 'dark');
assert.strictEqual(healed.trained_log['100'][0]._logId, 'L9');
assert.strictEqual(hooks.Storage.contractPartyLabel(healedSale, {}), 'Alex');
const namePath = Object.keys(contractFlat).find(path => path.indexOf('buyerName') >= 0);
let ownerDelContract = S.append(journalFromFlat('writer11', contractFlat), [{ path: namePath, op: 'del' }]);
assert.ok(!S.suspiciousLogRestores([ownerDelContract]).some(op => op.path === namePath), 'the device that wrote a contract field may delete it');
let wipeAll = S.observe(S.emptyJournal('wiper222'), [contractWriter]);
wipeAll = S.append(wipeAll, Object.keys(contractFlat).map(path => ({ path: path, op: 'del' })));
let healerAll = S.observe(S.emptyJournal('healer33'), [contractWriter, wipeAll]);
healerAll = S.append(healerAll, S.suspiciousLogRestores([contractWriter, wipeAll]));
const fullSale = S.unflatten(S.fold([], [contractWriter, wipeAll, healerAll]).flat).train_sales[0];
assert.strictEqual(fullSale.buyerName, 'Alex');
assert.strictEqual(fullSale.payments[0].amount, 23400000);
let pda = S.observe(contractWriter, [contractWiper]);
const logOnly = S.suspiciousLogRestores([contractWiper, pda]).filter(op => String(op.path).indexOf('log/') === 0);
assert.ok(logOnly.length > 0, '11.2.1 would have restored the train row only');
if (logOnly.length) pda = S.append(pda, logOnly);
const after1121 = S.unflatten(S.fold([], [pda, contractWiper]).flat).train_sales[0];
assert.ok(!after1121.buyerName, 'a 11.2.1 sync leaves the contract name wiped');
assert.strictEqual(after1121.payments[0].amount, 23400000);
assert.strictEqual(after1121.payments[0].date, '2026-11-18');
const secondOpen = S.suspiciousLogRestores([contractWiper, pda]);
assert.ok(secondOpen.some(op => op.path.indexOf('buyerName') >= 0 && op.value === 'Alex'), 'opening again after 11.2.1 still restores the contract');
assert.ok(secondOpen.some(op => op.path.indexOf('pricePerTrain') >= 0 && op.value === 500000));
assert.ok(secondOpen.some(op => op.path.indexOf('preferredStat') >= 0 && op.value === 'man'));
const shown = S.unflatten(S.fold([], [S.append(pda, secondOpen), contractWiper]).flat).train_sales[0];
assert.strictEqual(shown.buyerName, 'Alex');
assert.strictEqual(shown.pricePerTrain, 500000);
assert.strictEqual(shown.preferredStat, 'man');
assert.strictEqual(shown.totalTrains, 0);
assert.strictEqual(shown.openEnded, true);
assert.strictEqual(shown.payments[0].amount, 23400000);
assert.strictEqual(hooks.Storage.contractPartyLabel(shown, {}), 'Alex');
const baseOnly = { schema: 2, kind: 'base', legacyHash: 'h-contract', flat: { 'set/theme': 'dark' } };
let baseWiper = S.append(S.emptyJournal('wiper222'), [{ path: 'set/theme', op: 'del' }]);
const baseRestore = S.suspiciousLogRestores([baseWiper], [baseOnly]);
assert.strictEqual(baseRestore.length, 1);
assert.strictEqual(baseRestore[0].value, 'dark');

const owned = {};
Life.ingest(owned, [{ id: 'X', timestamp: 50, data: { receiver: '9', receiver_name: 'JT100', working_stats_received: '1,0,0' } }], { id: '10', name: 'Ada' });
assert.strictEqual(owned.X.directorId, '10');
assert.strictEqual(owned.X.directorSource, 'key-owner');
assert.strictEqual(owned.X.nameAt, 'JT100');
Life.ingest(owned, [{ id: 'Y', timestamp: 60, data: { receiver: '9', receiver_name: 'JT100', director: '11', director_name: 'Bea', working_stats_received: '0,1,0' } }], { id: '10', name: 'Ada' });
assert.strictEqual(owned.Y.directorId, '11');
assert.strictEqual(owned.Y.directorSource, 'log');
const mergedDirs = Life.mergeFiles({
    'tcm-life-a.json': { schema: 2, ownerId: '10', ownerName: 'Ada', entries: [{ id: 'X', empId: '9', ts: 50, man: 1, name: 'JT100', nameAt: 'JT100' }] },
    'tcm-life-b.json': { schema: 2, ownerId: '11', ownerName: 'Bea', entries: [{ id: 'Y', empId: '8', ts: 60, int: 1, name: 'Sam' }] }
});
assert.strictEqual(mergedDirs.X.directorId, '10');
assert.strictEqual(mergedDirs.Y.directorId, '11');
assert.strictEqual(mergedDirs.Y.directorSource, 'file-owner');
assert.strictEqual(Life.aggregate(mergedDirs, { directorId: '11' }).total, 1);
Life.ingest(mergedDirs, [{ id: 'X', empId: '9', ts: 50, man: 1, directorId: '11', directorName: 'Bea', directorSource: 'key-owner' }]);
assert.strictEqual(mergedDirs.X.directorId, '10');
assert.ok(mergedDirs['X|11'], 'a second director keeps a separate row');
assert.ok(Life.displayName({ empId: '9', nameAt: 'JT100' }, { '9': { current: 'Now' } }).indexOf('was JT100') >= 0);
assert.strictEqual(Life.displayName({ empId: '9' }, {}), '9');
assert.deepStrictEqual(Life.missingNameIds({ a: { empId: '9' } }, {}, { '9': { name: 'Roster' } }), []);
assert.strictEqual(Life.nameFromProfile({ profile: { name: 'Now' } }), 'Now');
const names = Life.mergeNames({ 'tcm-names-a.json': { schema: 2, kind: 'names', names: { '9': { current: 'Now', at: 'JT100' } } } });
assert.strictEqual(names['9'].current, 'Now');

const St = hooks.Storage;
const GS = hooks.GistSync;
GS._ready = true;
GS._journal = S.emptyJournal('trimdev1');
GS._flat = null;
St.set('lifetime_v1', { entries: {} });
St.set('trained_log', {});
for (let i = 0; i < 366; i++) St.logTrained('100', 'JT100', 1700000000 + i, { _logId: 'L' + i, man: 1, int: 0, end: 0 });
assert.strictEqual((St.getTrainedLog()['100'] || []).length, 365);
assert.strictEqual(St.countContractTrainsDone({ buyerEmpId: '100', startDate: '2023-11-14' }, St.getTrainedLog()), 366);
assert.strictEqual(St.getEmpAllTimeCount('100'), 366);
assert.ok(St.get('lifetime_v1', { entries: {} }).entries.L0);
assert.ok(!(GS._journal.ops || []).some(op => op.op === 'del'), 'the 365 cap must not delete gist history');
St.noteLifetime({ id: 'D1', empId: '7', name: 'Pat', nameAt: 'Pat', ts: 20, man: 1, int: 0, end: 0 });
assert.ok(St.backfillLifetimeOwner('42', 'Dir A') >= 1);
assert.strictEqual(St.get('lifetime_v1').entries.D1.directorId, '42');
St.mergeLifetimeFile(JSON.stringify({ schema: 2, kind: 'life', ownerId: '77', ownerName: 'Dir B', entries: [{ id: 'D2', empId: '8', name: 'Sam', ts: 21, man: 0, int: 1, end: 0 }] }));
assert.strictEqual(St.get('lifetime_v1').entries.D2.directorId, '77');
assert.strictEqual(St.get('lifetime_v1').entries.D2.directorSource, 'file-owner');
St.mergeLifetimeFile(JSON.stringify({ schema: 2, kind: 'life', ownerId: '99', entries: [{ id: 'D1', empId: '7', ts: 20, man: 1, directorId: '99', directorName: 'Other', directorSource: 'file-owner' }] }));
assert.strictEqual(St.get('lifetime_v1').entries.D1.directorId, '42');

console.log('dashboard: journal, lifetime, and hosts');
process.exit(0);
