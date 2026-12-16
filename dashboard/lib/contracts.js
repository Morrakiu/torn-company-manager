/* Training contracts share the script's sale/ journal paths. Edits never touch other records. */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.TCMContracts = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    function todayIso(now) {
        return new Date(now || Date.now()).toISOString().slice(0, 10);
    }
    function bad(v) {
        return v == null || String(v).trim() === '' || String(v) === 'undefined' || String(v) === 'null';
    }
    function party(c) {
        if (!bad(c.buyerName)) return String(c.buyerName);
        if (!bad(c.buyerEmpId)) return String(c.buyerEmpId);
        return c.id ? ('Contract ' + c.id) : 'Unknown employee';
    }
    function parse(flat, J) {
        const map = {};
        Object.keys(flat || {}).forEach(path => {
            if (path.indexOf('sale/') !== 0) return;
            const bits = path.slice(5).split('/');
            const id = J.dec(bits[0]);
            if (!map[id]) map[id] = { id: id, payments: [] };
            if (bits[1] === 'f' && bits[2]) map[id][J.dec(bits[2])] = flat[path];
            else if (bits[1] === 'p' && bits[2]) {
                const pay = Object.assign({ id: J.dec(bits[2]) }, flat[path] && typeof flat[path] === 'object' ? flat[path] : { amount: flat[path] });
                map[id].payments.push(pay);
            }
        });
        return Object.keys(map).map(id => map[id]).sort((a, b) => String(b.startDate || '').localeCompare(String(a.startDate || '')));
    }
    function trainsUsed(c, life) {
        const start = c.startDate || '1970-01-01';
        const seen = {};
        let n = 0;
        Object.keys(life || {}).forEach(id => {
            const row = life[id];
            if (!row || String(row.empId) !== String(c.buyerEmpId)) return;
            const ts = Number(row.ts) > 100000000000 ? Math.floor(Number(row.ts) / 1000) : Number(row.ts);
            if (!ts) return;
            const day = new Date(ts * 1000).toISOString().slice(0, 10);
            if (day < start) return;
            const key = String(row.id || id);
            if (seen[key]) return;
            seen[key] = 1;
            n++;
        });
        return n;
    }
    function openEnded(c) {
        if (c.openEnded === true) return true;
        if (c.openEnded === false) return false;
        return !(Number(c.totalTrains) > 0);
    }
    function daysRemaining(c, done, today) {
        if (c.endDate) {
            const end = Date.parse(c.endDate + 'T00:00:00Z');
            const start = Date.parse(today + 'T00:00:00Z');
            if (!isFinite(end) || !isFinite(start)) return null;
            return Math.round((end - start) / 86400000);
        }
        if (openEnded(c) || !(Number(c.totalTrains) > 0)) return null;
        const left = Math.max(0, Number(c.totalTrains) - (Number(done) || 0));
        const daily = Number(c.dailyReservation) || 0;
        if (!(daily > 0)) return null;
        return Math.ceil(left / daily);
    }
    function statusOf(c, done, today) {
        if (c.deleted === true) return 'deleted';
        if (c.active === false) return 'completed';
        if (c.startDate && c.startDate > today) return 'upcoming';
        if (!openEnded(c) && Number(c.totalTrains) > 0 && done >= Number(c.totalTrains)) return 'completed';
        const left = daysRemaining(c, done, today);
        if (left != null && left >= 0 && left <= 7) return 'expiring';
        return 'active';
    }
    function paid(c) {
        return (c.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0) || Number(c.prepaidAmount) || 0;
    }
    function contractedValue(c) {
        if (c.isFree === true || openEnded(c) || !(Number(c.totalTrains) > 0)) return 0;
        return Number(c.totalTrains) * (Number(c.pricePerTrain) || 0);
    }
    function summary(list, life, today) {
        const rows = list.filter(c => c.deleted !== true);
        let active = 0;
        let expiring = 0;
        let value = 0;
        rows.forEach(c => {
            const done = trainsUsed(c, life);
            const st = statusOf(c, done, today);
            if (st === 'active' || st === 'expiring') active++;
            if (st === 'expiring') expiring++;
            if (st === 'active' || st === 'expiring' || st === 'upcoming') value += contractedValue(c);
        });
        return { active: active, expiring: expiring, value: value, count: rows.length };
    }
    function pathsFor(id, rec, J) {
        const flat = {};
        const base = 'sale/' + J.enc(id);
        flat[base + '/@'] = 1;
        Object.keys(rec || {}).forEach(k => {
            if (k === 'id' || k === 'payments' || k === 'updatedAt') return;
            if (rec[k] === undefined) return;
            flat[base + '/f/' + J.enc(k)] = rec[k];
        });
        (rec.payments || []).forEach(p => {
            if (!p || p.id == null || p.id === '') return;
            const copy = Object.assign({}, p);
            delete copy.updatedAt;
            flat[base + '/p/' + J.enc(p.id)] = copy;
        });
        return flat;
    }
    function commit(flat, rec, J) {
        const id = String(rec.id);
        const prefix = 'sale/' + J.enc(id) + '/';
        const after = pathsFor(id, rec, J);
        const next = Object.assign({}, flat || {});
        Object.keys(next).forEach(p => {
            if (p.indexOf(prefix) === 0 && !Object.prototype.hasOwnProperty.call(after, p)) delete next[p];
        });
        Object.keys(after).forEach(p => { next[p] = after[p]; });
        return { flat: next, ops: J.diff(flat || {}, next) };
    }
    function withLog(rec, action, summaryText, when) {
        const next = Object.assign({}, rec);
        const log = Array.isArray(rec.changeLog) ? rec.changeLog.slice() : [];
        log.push({ at: when || new Date().toISOString(), action: action, summary: summaryText || action });
        next.changeLog = log.slice(-40);
        return next;
    }
    function blank(id) {
        return {
            id: id, buyerEmpId: '', buyerName: '', openEnded: true, isFree: false, freeTrains: 0,
            totalTrains: 0, pricePerTrain: 0, dailyReservation: 0, startDate: todayIso(), notes: '',
            payStatus: 'unpaid', prepaidAmount: 0, payments: [], active: true, deleted: false, preferredStat: ''
        };
    }
    return {
        parse: parse, trainsUsed: trainsUsed, openEnded: openEnded, daysRemaining: daysRemaining,
        statusOf: statusOf, paid: paid, contractedValue: contractedValue, summary: summary,
        party: party, pathsFor: pathsFor, commit: commit, withLog: withLog, blank: blank, todayIso: todayIso
    };
});
