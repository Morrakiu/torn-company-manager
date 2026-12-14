/* On-device dashboard cache. IndexedDB only. Secrets stay out of exports unless asked. */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.TCMCache = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const SCHEMA = 2;
    const SECRET_KEYS = { apiKey: 1, api_key: 1, githubToken: 1, ghToken: 1, token: 1, gistToken: 1, password: 1, secret: 1 };
    function migrate(db, oldVersion) {
        if (oldVersion < 1 && !db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
        if (oldVersion < 2) {
            ['logs', 'snapshots', 'names', 'life'].forEach(name => {
                if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
            });
            if (!db.objectStoreNames.contains('journal')) db.createObjectStore('journal');
            if (!db.objectStoreNames.contains('gistFiles')) db.createObjectStore('gistFiles', { keyPath: 'name' });
            if (!db.objectStoreNames.contains('ranges')) db.createObjectStore('ranges', { keyPath: 'id' });
        }
    }
    function scrub(value, secrets, includeSecrets) {
        if (includeSecrets) return value;
        const banned = {};
        (secrets || []).forEach(s => { if (s && String(s).length > 6) banned[String(s)] = 1; });
        function walk(v) {
            if (Array.isArray(v)) return v.map(walk);
            if (!v || typeof v !== 'object') {
                if (typeof v === 'string' && banned[v]) return '';
                return v;
            }
            const out = {};
            Object.keys(v).forEach(k => {
                if (SECRET_KEYS[k]) return;
                out[k] = walk(v[k]);
            });
            return out;
        }
        return walk(value);
    }
    function create(opts) {
        opts = opts || {};
        const factory = opts.indexedDB || (typeof indexedDB !== 'undefined' ? indexedDB : null);
        const dbName = opts.name || 'tcm-dashboard';
        function open() {
            if (!factory) return Promise.reject(new Error('IndexedDB is not available'));
            return new Promise((resolve, reject) => {
                const req = factory.open(dbName, SCHEMA);
                req.onupgradeneeded = function (ev) { migrate(req.result, ev.oldVersion); };
                req.onsuccess = function () { resolve(req.result); };
                req.onerror = function () { reject(req.error || new Error('IndexedDB open failed')); };
            });
        }
        function txDone(tx) {
            return new Promise((resolve, reject) => {
                tx.oncomplete = function () { resolve(); };
                tx.onerror = function () { reject(tx.error || new Error('IndexedDB transaction failed')); };
                tx.onabort = function () { reject(tx.error || new Error('IndexedDB transaction aborted')); };
            });
        }
        function all(store) {
            return new Promise((resolve, reject) => {
                const req = store.getAll();
                req.onsuccess = function () { resolve(req.result || []); };
                req.onerror = function () { reject(req.error); };
            });
        }
        function get(store, key) {
            return new Promise((resolve, reject) => {
                const req = store.get(key);
                req.onsuccess = function () { resolve(req.result); };
                req.onerror = function () { reject(req.error); };
            });
        }
        async function load() {
            const db = await open();
            const tx = db.transaction(['meta', 'logs', 'snapshots', 'names', 'journal', 'life', 'gistFiles', 'ranges'], 'readonly');
            const done = txDone(tx);
            const meta = {};
            const metaStore = tx.objectStore('meta');
            const keys = ['coverage', 'speed', 'lastSync', 'lastTorn', 'lastGist', 'revision', 'bytes', 'persisted'];
            for (let i = 0; i < keys.length; i++) meta[keys[i]] = await get(metaStore, keys[i]);
            const logs = await all(tx.objectStore('logs'));
            const lifeRows = await all(tx.objectStore('life'));
            const nameRows = await all(tx.objectStore('names'));
            const snapshots = await all(tx.objectStore('snapshots'));
            const gistRows = await all(tx.objectStore('gistFiles'));
            const journal = await get(tx.objectStore('journal'), 'state');
            await done;
            const life = {};
            lifeRows.forEach(row => { if (row && row.id) life[row.id] = row; });
            const names = {};
            nameRows.forEach(row => { if (row && row.id) names[row.id] = { current: row.current || '', at: row.at || '' }; });
            const files = {};
            const fileMeta = {};
            gistRows.forEach(row => {
                if (!row || !row.name) return;
                files[row.name] = row.content || '';
                fileMeta[row.name] = { size: row.size || 0, hash: row.hash || '' };
            });
            db.close();
            return {
                life: life, names: names, logs: logs, snapshots: snapshots, files: files, fileMeta: fileMeta,
                flat: (journal && journal.flat) || {}, journal: (journal && journal.journal) || null,
                conflicts: (journal && journal.conflicts) || [], company: (journal && journal.company) || null,
                coverage: meta.coverage || null, speed: meta.speed || null, lastSync: meta.lastSync || '', revision: meta.revision || '',
                bytes: meta.bytes || 0, persisted: meta.persisted || false
            };
        }
        async function save(bundle) {
            const db = await open();
            const tx = db.transaction(['meta', 'logs', 'snapshots', 'names', 'journal', 'life', 'gistFiles', 'ranges'], 'readwrite');
            const done = txDone(tx);
            const b = bundle || {};
            tx.objectStore('journal').put({
                id: 'state', flat: b.flat || {}, journal: b.journal || null, conflicts: b.conflicts || [], company: b.company || null
            }, 'state');
            const lifeStore = tx.objectStore('life');
            Object.keys(b.life || {}).forEach(id => { const row = Object.assign({}, b.life[id], { id: id }); lifeStore.put(row); });
            const nameStore = tx.objectStore('names');
            Object.keys(b.names || {}).forEach(id => {
                const rec = b.names[id] || {};
                nameStore.put({ id: id, current: rec.current || '', at: rec.at || '' });
            });
            (b.logs || []).forEach(row => { if (row && row.id) tx.objectStore('logs').put(row); });
            (b.snapshots || []).forEach(row => { if (row && row.id) tx.objectStore('snapshots').put(row); });
            Object.keys(b.files || {}).forEach(name => {
                const content = b.files[name];
                const meta = (b.fileMeta && b.fileMeta[name]) || {};
                tx.objectStore('gistFiles').put({ name: name, content: content, size: meta.size || String(content || '').length, hash: meta.hash || '' });
            });
            const meta = tx.objectStore('meta');
            meta.put(b.coverage || null, 'coverage');
            if (b.speed) meta.put(b.speed, 'speed');
            meta.put(b.lastSync || new Date().toISOString(), 'lastSync');
            if (b.revision) meta.put(b.revision, 'revision');
            const bytes = roughBytes(b);
            meta.put(bytes, 'bytes');
            await done;
            db.close();
            return bytes;
        }
        function roughBytes(b) {
            try { return JSON.stringify(scrub(b, [], false)).length; } catch (e) { return 0; }
        }
        async function clear() {
            const db = await open();
            const names = ['meta', 'logs', 'snapshots', 'names', 'journal', 'life', 'gistFiles', 'ranges'];
            const tx = db.transaction(names, 'readwrite');
            const done = txDone(tx);
            names.forEach(name => tx.objectStore(name).clear());
            await done;
            db.close();
        }
        async function persist() {
            let granted = false;
            try {
                const storage = (typeof navigator !== 'undefined' && navigator.storage) || opts.storage;
                if (storage && typeof storage.persist === 'function') granted = !!(await storage.persist());
            } catch (e) { granted = false; }
            try {
                const db = await open();
                const tx = db.transaction(['meta'], 'readwrite');
                tx.objectStore('meta').put(granted, 'persisted');
                await txDone(tx);
                db.close();
            } catch (e) {}
            return granted;
        }
        function exportBundle(bundle, options) {
            const opts2 = options || {};
            return scrub({
                schema: SCHEMA,
                kind: 'tcm-cache',
                life: bundle.life || {},
                names: bundle.names || {},
                logs: bundle.logs || [],
                snapshots: bundle.snapshots || [],
                flat: bundle.flat || {},
                journal: bundle.journal || null,
                conflicts: bundle.conflicts || [],
                company: bundle.company || null,
                coverage: bundle.coverage || null,
                speed: bundle.speed || null,
                files: bundle.files || {},
                fileMeta: bundle.fileMeta || {},
                revision: bundle.revision || '',
                lastSync: bundle.lastSync || ''
            }, opts2.secrets || [], !!opts2.includeSecrets);
        }
        function statusFrom(bundle) {
            const b = bundle || {};
            const ranges = (b.coverage && b.coverage.ranges) || [];
            return {
                bytes: b.bytes || roughBytes(b),
                lastSync: b.lastSync || '',
                ranges: ranges,
                open: b.coverage && b.coverage.open || null,
                logs: Object.keys(b.life || {}).length,
                names: Object.keys(b.names || {}).length,
                snapshots: (b.snapshots || []).length,
                revision: b.revision || ''
            };
        }
        return { load: load, save: save, clear: clear, persist: persist, exportBundle: exportBundle, statusFrom: statusFrom, open: open };
    }
    return { SCHEMA: SCHEMA, migrate: migrate, scrub: scrub, create: create };
});
