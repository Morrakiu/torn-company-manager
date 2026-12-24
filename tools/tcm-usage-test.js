#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { JSDOM } = require('jsdom');
const Usage = require('../dashboard/lib/usage.js');

const now = Date.parse('2026-12-16T00:10:00Z');
let bag = Usage.fresh();
bag = Usage.note(bag, 'catchup', now - 1000);
assert.strictEqual(Usage.summarize(bag, now).minute, 0, 'dashboard calls are not counted');

const file = Usage.scriptFile('dev1', {
    day: '2026-12-16', today: 12, stamps: [now - 1000, now - 200000],
    task: 'Refreshing company', taskAt: now - 2000
}, now);
assert.strictEqual(file.today, 12);
assert.strictEqual(file.stamps.length, 1);
assert.strictEqual(file.kind, 'usage');
assert.strictEqual(file.task, 'Refreshing company');
assert.ok(JSON.stringify(file).indexOf('api.torn.com') < 0);

const merged = Usage.mergeScript(bag, { 'tcm-usage-dev1.json': file }, now);
const view = Usage.summarize(merged, now);
assert.strictEqual(view.minute, 1);
assert.strictEqual(view.scriptToday, 12);
assert.strictEqual(view.task, 'Refreshing company');
assert.strictEqual(view.devices, 1);

const otherDay = Usage.mergeScript(bag, {
    'tcm-usage-dev2.json': Object.assign({}, file, { day: '2026-12-15', today: 99, stamps: [], task: '', taskAt: 0 })
}, now);
assert.strictEqual(otherDay.scriptToday, 0);

const two = Usage.mergeScript(Usage.fresh(), {
    'tcm-usage-dev1.json': file,
    'tcm-usage-dev2.json': Usage.scriptFile('dev2', {
        day: '2026-12-16', today: 8, stamps: [now - 500],
        task: 'Syncing gist', taskAt: now - 1000
    }, now)
}, now);
const twoView = Usage.summarize(two, now);
assert.strictEqual(twoView.minute, 2, 'script devices are added together');
assert.strictEqual(twoView.scriptToday, 20);
assert.strictEqual(twoView.devices, 2);
assert.strictEqual(twoView.task, '2 tasks');
assert.strictEqual(twoView.tasks.length, 2);

const stale = Usage.mergeScript(Usage.fresh(), {
    'tcm-usage-dev1.json': Usage.scriptFile('dev1', {
        day: '2026-12-16', today: 1, stamps: [],
        task: 'Fetching benchmark', taskAt: now - 120000
    }, now)
}, now);
assert.strictEqual(Usage.summarize(stale, now).task, '', 'a stale task is hidden');

const hot = Usage.mergeScript(Usage.fresh(), {
    'tcm-usage-hot.json': Usage.scriptFile('hot', { day: '2026-12-16', today: 70, stamps: Array.from({ length: 70 }, (_, i) => now - i) }, now)
}, now);
assert.strictEqual(Usage.summarize(hot, now).color, 'warn');
hot.stamps = hot.stamps.concat(Array.from({ length: 21 }, (_, i) => ({ t: now - 10 - i, s: 'script' })));
assert.strictEqual(Usage.summarize(hot, now).color, 'bad');

const src = fs.readFileSync(path.join(__dirname, '..', 'Torn_Company_Manager.user.js'), 'utf8');
assert.ok(src.indexOf('_tcmNoteTornCall();\n            const _bustedUrl') > 0);
assert.ok(src.indexOf("tcm-usage-' + id + '.json'") >= 0);
assert.ok(src.indexOf('publishUsage') >= 0);
assert.ok(src.indexOf("Refreshing company") >= 0);
assert.ok(src.indexOf('GoogleSync') < 0);
assert.ok(src.indexOf('script.google.com') < 0);
assert.ok(src.indexOf('syncSheets') < 0);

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
hooks.noteTornCall();
hooks.beginTask('refresh', 'Refreshing company');
const live = hooks.usageFile('testdev1');
assert.strictEqual(live.today, 1);
assert.strictEqual(live.task, 'Refreshing company');
assert.ok(live.taskAt > 0);
hooks.endTask('refresh');
assert.strictEqual(hooks.usageFile('testdev1').task, '');
const folded = hooks.GistJournal.unflatten(hooks.GistJournal.flatten({
    google_sync_cfg: { enabled: true, webAppUrl: 'https://example.invalid/hook' },
    settings: { theme: 'dark' }
}));
assert.strictEqual(folded.google_sync_cfg.enabled, true);
assert.strictEqual(folded.settings.theme, 'dark');
console.log('usage: script-only minute, current task, multi-device sum, leftover goog fields');
process.exit(0);
