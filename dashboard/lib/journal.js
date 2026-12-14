/* Schema-2 gist journal. Same merge rules as the userscript's GistJournal.
   This file does not know the Torn API key or the GitHub token. */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.TCMJournal = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    function clone(v) {
        if (v == null) return v;
        return JSON.parse(JSON.stringify(v));
    }
    function canon(v) {
        if (v === undefined) return 'null';
        if (v === null || typeof v !== 'object') return JSON.stringify(v);
        if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
        const keys = Object.keys(v).sort();
        return '{' + keys.map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
    }
    function same(a, b) { return canon(a) === canon(b); }
    function hash(s) {
        let h = 2166136261;
        const str = String(s);
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return (h >>> 0).toString(16);
    }
    function enc(s) { return encodeURIComponent(String(s)); }
    function dec(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
    function isSecretKey(k, v) {
        if (k === 'updatedAt') return true;
        const names = ['apiKey', 'api_key', 'companyKey', 'company_key', 'password', 'token', 'secret', 'masterKey', 'master_key', 'githubToken', 'gistToken'];
        if (names.indexOf(k) >= 0) return true;
        return /key|secret|token|password/i.test(k) && typeof v === 'string' && v.length > 24;
    }
    function isDatePath(path) {
        return /\/lastLogPostDateTCT$|\/lastPostDateTCT$/.test(String(path || ''));
    }
    function logKey(e) {
        if (!e || typeof e !== 'object') return '';
        return String(e._logId || e.ts || ((e.date || '') + '|' + (e.note || '') + '|' + (e.amount || '')));
    }
    function saleKey(c) {
        if (!c) return '';
        return String(c.id || ((c.paidAt || '') + '|' + (c.totalEarned || 0) + '|' + (c.buyerEmpId || '')));
    }
    function emptyJournal(deviceId) {
        return { schema: 2, deviceId: deviceId, lamport: 0, seq: 0, seen: {}, ops: [] };
    }
    function diff(prev, next) {
        const ops = [];
        const keys = {};
        Object.keys(prev || {}).forEach(k => { keys[k] = 1; });
        Object.keys(next || {}).forEach(k => { keys[k] = 1; });
        Object.keys(keys).sort().forEach(path => {
            const hasP = !!(prev && Object.prototype.hasOwnProperty.call(prev, path));
            const hasN = !!(next && Object.prototype.hasOwnProperty.call(next, path));
            if (hasP && !hasN) ops.push({ path: path, op: 'del' });
            else if (hasN && (!hasP || !same(prev[path], next[path]))) ops.push({ path: path, op: 'set', value: clone(next[path]) });
        });
        return ops;
    }
    function observe(journal, others) {
        const j = clone(journal);
        j.seen = Object.assign({}, j.seen || {});
        j.ops = j.ops || [];
        (others || []).forEach(o => {
            if (!o || !o.deviceId || o.deviceId === j.deviceId) return;
            let maxSeq = 0;
            let maxL = Number(o.lamport) || 0;
            (o.ops || []).forEach(op => {
                if ((op.seq || 0) > maxSeq) maxSeq = op.seq;
                if ((op.lamport || 0) > maxL) maxL = op.lamport;
            });
            j.seen[o.deviceId] = Math.max(j.seen[o.deviceId] || 0, maxSeq);
            j.lamport = Math.max(j.lamport || 0, maxL);
        });
        return j;
    }
    function isAfter(later, earlier) {
        if (!later || !earlier || later.id === earlier.id) return false;
        if (later.device && later.device === earlier.device) return (later.seq || 0) > (earlier.seq || 0);
        return ((later.seen || {})[earlier.device] || 0) >= (earlier.seq || 0);
    }
    function cmp(a, b) {
        if ((a.lamport || 0) !== (b.lamport || 0)) return (a.lamport || 0) - (b.lamport || 0);
        const ad = String(a.device || '');
        const bd = String(b.device || '');
        if (ad !== bd) return ad < bd ? -1 : 1;
        return (a.seq || 0) - (b.seq || 0);
    }
    function maximal(ops) {
        return ops.filter(a => !ops.some(b => b && a && b.id !== a.id && isAfter(b, a)));
    }
    function compactOps(ops) {
        const by = new Map();
        ops.forEach(op => {
            if (!op || !op.path) return;
            if (!by.has(op.path) || (op.seq || 0) >= (by.get(op.path).seq || 0)) by.set(op.path, op);
        });
        return Array.from(by.values()).sort((a, b) => (a.seq || 0) - (b.seq || 0));
    }
    function append(journal, rawOps) {
        const j = clone(journal);
        j.ops = j.ops || [];
        j.seen = Object.assign({}, j.seen || {});
        (rawOps || []).forEach(raw => {
            if (!raw || !raw.path) return;
            j.seq = (j.seq || 0) + 1;
            j.lamport = (j.lamport || 0) + 1;
            const op = {
                id: j.deviceId + ':' + j.seq,
                seq: j.seq,
                lamport: j.lamport,
                device: j.deviceId,
                seen: Object.assign({}, j.seen),
                path: raw.path,
                op: raw.op === 'del' ? 'del' : 'set'
            };
            if (op.op === 'set') op.value = clone(raw.value);
            j.ops.push(op);
        });
        j.ops = compactOps(j.ops);
        return j;
    }
    function fold(bases, journals) {
        const ops = [];
        const seenIds = new Set();
        const seenHash = new Set();
        (bases || []).forEach(b => {
            if (!b || !b.legacyHash || !b.flat || seenHash.has(b.legacyHash)) return;
            seenHash.add(b.legacyHash);
            Object.keys(b.flat).forEach(path => {
                const id = 'base:' + b.legacyHash + ':' + path;
                if (seenIds.has(id)) return;
                seenIds.add(id);
                ops.push({
                    id: id, seq: 0, lamport: 0, device: 'base:' + b.legacyHash, seen: {},
                    path: path, op: 'set', value: b.flat[path]
                });
            });
        });
        (journals || []).forEach(j => {
            ((j && j.ops) || []).forEach(op => {
                if (!op || !op.id || !op.path || seenIds.has(op.id)) return;
                seenIds.add(op.id);
                ops.push(op);
            });
        });
        const byPath = new Map();
        ops.forEach(op => {
            if (!byPath.has(op.path)) byPath.set(op.path, []);
            byPath.get(op.path).push(op);
        });
        const flat = {};
        const conflicts = [];
        for (const [path, list] of byPath) {
            if (isDatePath(path)) {
                const sets = list.filter(op => op.op !== 'del' && op.value != null && String(op.value) !== '');
                if (!sets.length) continue;
                let best = String(sets[0].value);
                for (let i = 1; i < sets.length; i++) if (String(sets[i].value) > best) best = String(sets[i].value);
                flat[path] = best;
                continue;
            }
            const maxes = maximal(list).sort(cmp);
            const winner = maxes[maxes.length - 1];
            if (!winner) continue;
            if (winner.op !== 'del') flat[path] = winner.value;
            const distinct = [];
            const sigs = new Set();
            maxes.forEach(op => {
                const sig = op.op === 'del' ? 'del' : canon(op.value);
                if (sigs.has(sig)) return;
                sigs.add(sig);
                distinct.push({ device: op.device, lamport: op.lamport || 0, op: op.op, value: op.op === 'del' ? null : op.value });
            });
            if (distinct.length > 1) {
                conflicts.push({
                    id: path + '|' + hash(distinct.map(d => d.device + ':' + (d.op === 'del' ? 'del' : canon(d.value))).sort().join('|')),
                    path: path,
                    kept: winner.op === 'del' ? null : winner.value,
                    keptDevice: winner.device,
                    values: distinct
                });
            }
        }
        return { flat: flat, conflicts: conflicts };
    }
    function canonical(journal) {
        const ops = (journal.ops || []).map(op => {
            const out = {
                id: op.id, seq: op.seq, lamport: op.lamport, device: op.device,
                seen: op.seen || {}, path: op.path, op: op.op
            };
            if (op.op !== 'del') out.value = op.value;
            return out;
        });
        return canon({
            schema: 2,
            deviceId: journal.deviceId,
            lamport: journal.lamport || 0,
            seq: journal.seq || 0,
            seen: journal.seen || {},
            ops: ops
        });
    }
    return {
        clone: clone, canon: canon, same: same, hash: hash, enc: enc, dec: dec,
        isSecretKey: isSecretKey, emptyJournal: emptyJournal, diff: diff,
        observe: observe, append: append, fold: fold, canonical: canonical,
        cmp: cmp, maximal: maximal, isAfter: isAfter,
        logKey: logKey, saleKey: saleKey, isDatePath: isDatePath
    };
});
