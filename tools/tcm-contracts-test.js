#!/usr/bin/env node
'use strict';
const assert = require('assert');
const J = require('../dashboard/lib/journal.js');
const C = require('../dashboard/lib/contracts.js');

const today = '2026-12-14';
const flat = {};
function put(rec) {
    const part = C.pathsFor(rec.id, rec, J);
    Object.keys(part).forEach(k => { flat[k] = part[k]; });
}
put({
    id: '1', buyerEmpId: '9', buyerName: 'JT100', openEnded: false, totalTrains: 10, pricePerTrain: 1000,
    dailyReservation: 2, startDate: '2026-12-01', notes: 'alpha', active: true, payments: [{ id: 'p1', amount: 5000, date: '2026-12-01', note: 'start' }]
});
put({ id: '2', buyerEmpId: '8', buyerName: 'Sam', openEnded: true, pricePerTrain: 50, dailyReservation: 1, startDate: '2026-12-20', active: true, notes: '' });
flat['log/9/L1'] = { name: 'JT100', _logId: 'L1' };
const list = C.parse(flat, J);
assert.strictEqual(list.length, 2);
assert.strictEqual(list.find(c => c.id === '1').payments[0].amount, 5000);
const life = { L1: { id: 'L1', empId: '9', ts: Math.floor(Date.parse('2026-12-10T00:00:00Z') / 1000), man: 1 } };
const jt = list.find(c => c.id === '1');
assert.strictEqual(C.trainsUsed(jt, life), 1);
const at = Date.parse('2026-12-11T00:00:00Z');
const logged = {};
logged['log/' + encodeURIComponent('9') + '/' + encodeURIComponent(String(at))] = { date: '2026-12-11', ts: at, name: 'JT100' };
assert.strictEqual(C.trainsUsed(jt, {}, { flat: logged, J: J }), 1, 'a script log row counts before Torn\'s log arrives');
assert.strictEqual(C.trainsUsed(jt, life, { flat: logged, J: J }), 2);
const same = { click: { id: 'ts:' + at + ':9', empId: '9', ts: Math.floor(at / 1000) } };
assert.strictEqual(C.trainsUsed(jt, same, { flat: logged, J: J }), 1, 'the gist log and the lifetime copy are one train');
assert.strictEqual(C.trainsUsed(jt, life), 1);
assert.strictEqual(C.statusOf(jt, 1, today), 'expiring');
assert.ok(C.daysRemaining(jt, 1, today) <= 7);
assert.strictEqual(C.statusOf(list.find(c => c.id === '2'), 0, today), 'upcoming');
const ended = Object.assign({}, jt, { active: false });
assert.strictEqual(C.statusOf(ended, 1, today), 'completed');

const edited = C.withLog(Object.assign({}, jt, { notes: 'beta' }), 'Edited', 'notes');
const result = C.commit(flat, edited, J);
assert.ok(result.ops.every(op => op.path.indexOf('sale/' + encodeURIComponent('1') + '/') === 0));
assert.ok(result.ops.some(op => op.op === 'set' && String(op.path).indexOf('notes') >= 0));
assert.strictEqual(result.flat['log/9/L1'].name, 'JT100');
assert.strictEqual(result.ops.filter(op => op.path.indexOf('log/') === 0).length, 0);
const other = C.parse(result.flat, J).find(c => c.id === '2');
assert.strictEqual(other.buyerName, 'Sam');
const removed = C.commit(result.flat, Object.assign({}, edited, { deleted: true, active: false }), J);
assert.strictEqual(C.parse(removed.flat, J).find(c => c.id === '1').deleted, true);
assert.ok(C.parse(removed.flat, J).find(c => c.id === '2'));
const sum = C.summary(list, life, today);
assert.strictEqual(sum.expiring, 1);
assert.strictEqual(sum.value, 10000);
console.log('contracts: list, edit, delete, progress');
