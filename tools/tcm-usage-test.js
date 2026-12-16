#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const Usage = require('../dashboard/lib/usage.js');

const now = Date.parse('2026-12-16T00:10:00Z');
let bag = Usage.fresh();
bag = Usage.note(bag, 'catchup', now - 1000);
bag = Usage.note(bag, 'verify', now - 2000);
bag = Usage.note(bag, 'names', now - 3000);
bag = Usage.note(bag, 'other', now - 70000);
bag = Usage.note(bag, 'https://api.torn.com/user/?key=AbCdEfGhIjKlMnOp', now - 500);
const view = Usage.summarize(bag, now);
assert.strictEqual(view.minute, 4);
assert.strictEqual(view.by.catchup, 1);
assert.strictEqual(view.by.verify, 1);
assert.strictEqual(view.by.names, 1);
assert.strictEqual(view.by.other, 1);
assert.strictEqual(view.by.script, 0);
assert.ok(JSON.stringify(bag).indexOf('AbCdEfGhIjKlMnOp') < 0);
assert.ok(JSON.stringify(bag).indexOf('api.torn.com') < 0);
assert.strictEqual(view.color, 'ok');
const hot = Usage.fresh();
for (let i = 0; i < 70; i++) hot.stamps.push({ t: now - i, s: 'catchup' });
assert.strictEqual(Usage.summarize(hot, now).color, 'warn');
hot.stamps.push({ t: now, s: 'catchup' });
for (let i = 0; i < 20; i++) hot.stamps.push({ t: now - 10 - i, s: 'verify' });
assert.strictEqual(Usage.summarize(hot, now).color, 'bad');

const file = Usage.scriptFile('dev1', { day: '2026-12-16', today: 12, stamps: [now - 1000, now - 200000] }, now);
assert.strictEqual(file.today, 12);
assert.strictEqual(file.stamps.length, 1);
assert.strictEqual(file.kind, 'usage');
const merged = Usage.mergeScript(bag, { 'tcm-usage-dev1.json': file }, now);
assert.strictEqual(Usage.summarize(merged, now).by.script, 1);
assert.strictEqual(merged.scriptToday, 12);
const otherDay = Usage.mergeScript(bag, { 'tcm-usage-dev2.json': Object.assign({}, file, { day: '2026-12-15', today: 99, stamps: [] }) }, now);
assert.strictEqual(otherDay.scriptToday, 0);

const src = fs.readFileSync(path.join(__dirname, '..', 'Torn_Company_Manager.user.js'), 'utf8');
assert.ok(src.indexOf('_tcmNoteTornCall();\n            const _bustedUrl') > 0);
assert.ok(src.indexOf("tcm-usage-' + id + '.json'") >= 0);
console.log('usage: rolling minute, sources, script file, no secrets');
