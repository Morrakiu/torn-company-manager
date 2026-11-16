#!/usr/bin/env node
'use strict';
/* API key load on a cold start. Fake keys only. This does not talk to Torn or Torn PDA. */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const assert = require('assert');

const src = fs.readFileSync(path.join(__dirname, '..', 'Torn_Company_Manager.user.js'), 'utf8');
const body = src.replace(/^\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==\s*/, '');
const KEY = 'AbCdEfGhIjKlMnOp';

function dom() {
    return new JSDOM('<!doctype html><html><body><div id="company-wrapper"></div></body></html>', {
        url: 'https://www.torn.com/companies.php',
        runScripts: 'outside-only',
        pretendToBeVisual: true
    });
}
function pdaGm(window) {
    window.GM_getValue = (k, d) => {
        const r = window.localStorage.getItem(k);
        if (typeof r !== 'string') return d;
        if (!r.startsWith('GMV2_')) return r;
        const json = r.slice(5);
        if (json === 'undefined') return d;
        try { return JSON.parse(json); } catch (e) { return d; }
    };
    window.GM_setValue = (k, v) => {
        const s = JSON.stringify(v);
        if (s === undefined) { window.localStorage.removeItem(k); return; }
        window.localStorage.setItem(k, 'GMV2_' + s);
    };
    window.GM_deleteValue = (k) => { window.localStorage.removeItem(k); };
    window.GM_listValues = () => {
        const keys = [];
        for (let i = 0; i < window.localStorage.length; i++) keys.push(window.localStorage.key(i));
        return keys;
    };
    window.GM_addStyle = () => {};
    window.GM_setClipboard = () => {};
    window.GM_xmlhttpRequest = () => {};
    window.requestIdleCallback = (cb) => setTimeout(() => cb({ timeRemaining: () => 50 }), 0);
}
function boot(window, hooks) {
    window.__TCM_TEST_HOOKS = hooks;
    window.eval(body);
    return hooks;
}
function copyStorage(from, to) {
    for (let i = 0; i < from.localStorage.length; i++) {
        const k = from.localStorage.key(i);
        to.localStorage.setItem(k, from.localStorage.getItem(k));
    }
}

async function main() {
    const first = dom().window;
    pdaGm(first);
    const hooks = boot(first, {});
    assert.strictEqual(hooks.looksLikeTornKey(KEY), true);
    assert.strictEqual(hooks.decodeApiMaterial(btoa(KEY)).key, KEY, 'base64 key');
    assert.strictEqual(hooks.decodeApiMaterial(KEY).key, KEY, 'plain key is not decoded again');
    assert.strictEqual(hooks.decodeApiMaterial('s:' + btoa(KEY)).key, KEY, 's: prefix');
    assert.strictEqual(hooks.decodeApiMaterial('GMV2_' + JSON.stringify(btoa(KEY))).key, KEY, 'GMV2 wrapper');
    assert.strictEqual(hooks.decodeApiMaterial(btoa('GMV2_' + JSON.stringify(btoa(KEY)))).key, KEY, 'base64 of a GMV2 wrapper');
    const junk = '!!!not-a-key!!!';
    assert.strictEqual(hooks.decodeApiMaterial(junk).key, '', 'unreadable material is not a key');
    assert.strictEqual(hooks.classifyApiFailure({ code: 2 }).kind, 'auth');
    assert.strictEqual(hooks.classifyApiFailure({ code: 5 }).kind, 'retry');
    assert.strictEqual(hooks.classifyApiFailure({ code: 16 }).kind, 'access');
    assert.strictEqual(hooks.classifyApiFailure({ code: -2, status: 0 }).kind, 'retry');
    assert.strictEqual(hooks.classifyApiFailure({ code: -1 }).message.includes('Incorrect'), false);
    assert.strictEqual(hooks.GistJournal.isSecretKey('apiKey', KEY), true);

    hooks.Storage.setApiKey(KEY);
    assert.strictEqual(hooks.Storage.getApiKey(), KEY);
    const saved = first.localStorage.getItem('TCM_v2_apiKey');
    assert.ok(saved && saved.indexOf(KEY) === -1, 'the page store does not keep the raw key');

    const cold = dom().window;
    pdaGm(cold);
    copyStorage(first, cold);
    const before = cold.localStorage.getItem('TCM_v2_apiKey');
    first.close();
    const coldHooks = boot(cold, {});
    await coldHooks.hydrateApiKey();
    assert.strictEqual(coldHooks.Storage.getApiKey(), KEY, 'a PDA-style cold start loads the saved key');
    assert.strictEqual(cold.localStorage.getItem('TCM_v2_apiKey'), before, 'a good key is not rewritten');
    cold.close();

    const promised = dom().window;
    pdaGm(promised);
    const realGet = promised.GM_getValue;
    promised.localStorage.setItem('TCM_v2_apiKey', 'GMV2_' + JSON.stringify(btoa(KEY)));
    promised.GM_getValue = (k, d) => Promise.resolve(realGet(k, d));
    const pHooks = boot(promised, {});
    assert.strictEqual(pHooks.Storage.getApiKey(), '', 'a promise is not treated as the key text');
    assert.ok(!String(promised.localStorage.getItem('TCM_v2_apiKey')).includes('object Promise'));
    await pHooks.hydrateApiKey();
    assert.strictEqual(pHooks.Storage.getApiKey(), KEY, 'hydrate waits for the promise');
    assert.ok(!String(promised.localStorage.getItem('TCM_v2_apiKey')).includes('object Promise'));
    promised.close();

    const pdaOnly = dom().window;
    pdaGm(pdaOnly);
    const store = {};
    pdaOnly.PDA_storage = {
        get: (k) => Promise.resolve(Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
        set: (k, v) => { store[k] = v; return Promise.resolve(); }
    };
    pdaOnly.GM_getValue = () => '';
    const pdaHooks = boot(pdaOnly, {});
    store.TCM_v2_apiKey = btoa(KEY);
    await pdaHooks.hydrateApiKey();
    assert.strictEqual(pdaHooks.Storage.getApiKey(), KEY, 'PDA script storage restores a key missing from page storage');
    pdaOnly.close();

    const legacy = dom().window;
    pdaGm(legacy);
    legacy.localStorage.setItem('TCM_v2_apiKey', KEY);
    const legHooks = boot(legacy, {});
    await legHooks.hydrateApiKey();
    assert.strictEqual(legHooks.Storage.getApiKey(), KEY, 'a legacy plain key still loads');
    assert.strictEqual(legHooks.Storage.getApiKey(), KEY, 'reading it again does not change it');
    legacy.close();

    const bad = dom().window;
    pdaGm(bad);
    bad.localStorage.setItem('TCM_v2_apiKey', 'GMV2_' + JSON.stringify(junk));
    const badBefore = bad.localStorage.getItem('TCM_v2_apiKey');
    const badHooks = boot(bad, {});
    await badHooks.hydrateApiKey();
    assert.strictEqual(badHooks.Storage.getApiKey(), '');
    assert.strictEqual(bad.localStorage.getItem('TCM_v2_apiKey'), badBefore, 'unreadable storage is not overwritten');
    bad.close();

    console.log('api key: cold start keeps a saved key');
    process.exit(0);
}
main().catch((err) => { console.error(err); process.exit(1); });
