#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { JSDOM } = require('jsdom');

const src = fs.readFileSync(path.join(__dirname, '..', 'Torn_Company_Manager.user.js'), 'utf8');
const body = src.replace(/^\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==\s*/, '');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://www.torn.com/companies.php', runScripts: 'outside-only' });
const window = dom.window;
const store = {};
let xhr = 0;
window.GM_getValue = (k, d) => (k in store ? store[k] : d);
window.GM_setValue = (k, v) => { store[k] = v; };
window.GM_deleteValue = (k) => { delete store[k]; };
window.GM_listValues = () => Object.keys(store);
window.GM_addStyle = () => {};
window.GM_setClipboard = () => {};
window.GM_xmlhttpRequest = () => { xhr += 1; };
window.requestIdleCallback = (cb) => setTimeout(() => cb({ timeRemaining: () => 50 }), 0);
const hooks = {};
window.__TCM_TEST_HOOKS = hooks;
window.eval(body);

assert.ok(src.includes('id="tcm-btn-dashboard"'));
assert.ok(src.includes('aria-label="Open dashboard"'));
assert.ok(src.includes('title="Open dashboard"'));
const fallback = 'https://morrakiu.github.io/torn-company-manager/dashboard/';
assert.strictEqual(hooks.defaultDashboardUrl, fallback);
assert.strictEqual(hooks.dashboardUrl(''), fallback);
assert.strictEqual(hooks.dashboardUrl('   '), fallback);
assert.strictEqual(hooks.dashboardUrl('http://morrakiu.github.io/torn-company-manager/dashboard/'), null);
assert.strictEqual(hooks.dashboardUrl('javascript:alert(1)'), null);
const cleaned = hooks.dashboardUrl('https://morrakiu.github.io/torn-company-manager/dashboard/?apiKey=AbCdEfGhIjKlMnOp&token=ghp_secret');
assert.strictEqual(cleaned, fallback);
assert.ok(cleaned.indexOf('AbCdEfGhIjKlMnOp') < 0);
assert.ok(cleaned.indexOf('ghp_secret') < 0);
assert.strictEqual(hooks.dashboardUrl('https://example.com/dash/path?x=1#frag'), 'https://example.com/dash/path');
assert.strictEqual(hooks.dashboardUrl('https://example.com/AbCdEfGhIjKlMnOp/dash', ['AbCdEfGhIjKlMnOp']), null);

const opened = [];
window.open = (url) => { opened.push(url); return { closed: false }; };
const viaWindow = hooks.openDashboard('https://example.com/board?key=AbCdEfGhIjKlMnOp', ['AbCdEfGhIjKlMnOp']);
assert.strictEqual(viaWindow.via, 'window');
assert.strictEqual(viaWindow.url, fallback);
assert.strictEqual(opened[0], fallback);
assert.strictEqual(xhr, 0);

window.open = () => null;
const viaAnchor = hooks.openDashboard('', []);
assert.strictEqual(viaAnchor.via, 'anchor');
assert.strictEqual(viaAnchor.url, fallback);
assert.strictEqual(xhr, 0);
const bar = window.document.getElementById('tcm-btn-dashboard');
if (bar) {
    assert.strictEqual(bar.getAttribute('aria-label'), 'Open dashboard');
    assert.strictEqual(bar.getAttribute('title'), 'Open dashboard');
}

console.log('dashboard link: https only, no secrets, PDA anchor fallback');
process.exit(0);
