/* Lifetime company-train log. Torn API pages only. No gameplay requests. */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.TCMLife = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    function listEntries(data) {
        const raw = data && data.log;
        if (!raw) return [];
        if (Array.isArray(raw)) return raw.map((e, i) => Object.assign({ id: e && e.id }, e));
        return Object.keys(raw).map(id => {
            const e = raw[id] || {};
            if (!e.id) e.id = id;
            return e;
        });
    }
    function readLink(link) {
        if (typeof link !== 'string' || !link) return null;
        try {
            const u = new URL(link, 'https://api.torn.com');
            if (!/\/user\/log\/?$/.test(u.pathname || '')) return null;
            const logParam = u.searchParams.get('log') || '';
            if (logParam && logParam.split(',').indexOf('6263') === -1) return null;
            const toRaw = u.searchParams.get('to');
            const nano = u.searchParams.get('nanostamp');
            const hasTo = toRaw != null && toRaw !== '' && isFinite(Number(toRaw));
            return { to: hasTo ? Math.floor(Number(toRaw)) : null, nanostamp: nano ? String(nano) : '' };
        } catch (e) { return null; }
    }
    /* Same cursor rules as the userscript: follow prev/nanostamp, never skip a shared second. */
    function nextPage(data, state) {
        state = state || {};
        const pageSize = state.pageSize || 100;
        const toTs = state.toTs;
        const nanostamp = state.nanostamp || '';
        const fromTs = state.fromTs || 0;
        const entryCount = state.entryCount || 0;
        const oldest = state.oldest;
        const oldestCount = state.oldestCount || 0;
        const meta = (data && data._metadata) || {};
        const links = meta.links || {};
        function nanoStep(parsed) {
            if (!parsed || !parsed.nanostamp || parsed.nanostamp === nanostamp) return null;
            return { toTs: null, nanostamp: parsed.nanostamp };
        }
        function toStep(parsed) {
            if (!parsed || parsed.nanostamp || parsed.to == null) return null;
            if (parsed.to < toTs && parsed.to >= fromTs) return { toTs: parsed.to, nanostamp: '' };
            return null;
        }
        const prev = readLink(links.prev);
        const next = readLink(links.next);
        const byPrevNano = nanoStep(prev);
        if (byPrevNano) return byPrevNano;
        const metaNano = meta.nanostamp != null && String(meta.nanostamp) !== '' ? String(meta.nanostamp) : '';
        if (metaNano && metaNano !== nanostamp) return { toTs: null, nanostamp: metaNano };
        const byNextNano = nanoStep(next);
        if (byNextNano) return byNextNano;
        const byPrevTo = toStep(prev);
        if (byPrevTo) return byPrevTo;
        const byNextTo = toStep(next);
        if (byNextTo) return byNextTo;
        if (entryCount >= pageSize && oldest != null && oldestCount > 0 && oldestCount < entryCount && toTs !== oldest && oldest >= fromTs) {
            return { toTs: oldest, nanostamp: '' };
        }
        return null;
    }
    function statOf(entry) {
        const raw = entry && entry.data && entry.data.working_stats_received;
        if (typeof raw === 'string' && raw) {
            const parts = raw.split(',');
            return { man: parseInt(parts[0], 10) || 0, int: parseInt(parts[1], 10) || 0, end: parseInt(parts[2], 10) || 0 };
        }
        const named = String((entry && (entry.title || entry.category)) || '').toLowerCase();
        if (named.indexOf('manual') >= 0) return { man: 1, int: 0, end: 0 };
        if (named.indexOf('intelligen') >= 0) return { man: 0, int: 1, end: 0 };
        if (named.indexOf('endurance') >= 0) return { man: 0, int: 0, end: 1 };
        return { man: Number(entry && entry.man) || 0, int: Number(entry && entry.int) || 0, end: Number(entry && entry.end) || 0 };
    }
    function normalize(entry) {
        if (!entry) return null;
        const empId = String((entry.data && (entry.data.receiver || entry.data.employee)) || entry.empId || '');
        const id = String(entry.id || entry._logId || '');
        const ts = Number(entry.timestamp || entry.ts || 0);
        if (!empId || !id || !ts) return null;
        const stats = statOf(entry);
        return {
            id: id,
            empId: empId,
            name: (entry.data && entry.data.receiver_name) || entry.name || '',
            ts: ts,
            man: stats.man,
            int: stats.int,
            end: stats.end,
            company: entry.data && entry.data.company != null ? String(entry.data.company) : (entry.company || '')
        };
    }
    function ingest(store, rows) {
        const bag = store || {};
        let added = 0;
        (rows || []).forEach(row => {
            const n = row && row.empId ? row : normalize(row);
            if (!n) return;
            const prev = bag[n.id];
            if (prev && prev.ts === n.ts && prev.man === n.man && prev.int === n.int && prev.end === n.end) return;
            bag[n.id] = n;
            added++;
        });
        return { store: bag, added: added };
    }
    function aggregate(store, opts) {
        opts = opts || {};
        const from = opts.from ? Date.parse(opts.from) : 0;
        const to = opts.to ? Date.parse(opts.to) + 86400000 : Infinity;
        const emp = opts.empId ? String(opts.empId) : '';
        const stat = opts.stat || '';
        const current = opts.currentIds || null;
        const byEmp = {};
        const byMonth = {};
        let total = 0;
        Object.keys(store || {}).forEach(id => {
            const row = store[id];
            const ms = (Number(row.ts) > 100000000000 ? Number(row.ts) : Number(row.ts) * 1000);
            if (ms < from || ms >= to) return;
            if (emp && row.empId !== emp) return;
            const dominant = row.man >= row.int && row.man >= row.end ? 'man' : (row.int >= row.end ? 'int' : 'end');
            if (stat && dominant !== stat && !(row[stat] > 0)) return;
            if (!byEmp[row.empId]) byEmp[row.empId] = { empId: row.empId, name: row.name || '', trains: 0, man: 0, int: 0, end: 0, first: ms, last: ms, former: false };
            const rec = byEmp[row.empId];
            rec.trains += 1;
            rec.man += row.man || 0;
            rec.int += row.int || 0;
            rec.end += row.end || 0;
            if (row.name) rec.name = row.name;
            if (ms < rec.first) rec.first = ms;
            if (ms > rec.last) rec.last = ms;
            rec.former = !!(current && !current[row.empId]);
            const month = new Date(ms).toISOString().slice(0, 7);
            byMonth[month] = (byMonth[month] || 0) + 1;
            total += 1;
        });
        const players = Object.keys(byEmp).map(k => byEmp[k]).sort((a, b) => b.trains - a.trains || a.name.localeCompare(b.name));
        const months = Object.keys(byMonth).sort().map(m => ({ month: m, trains: byMonth[m] }));
        return { total: total, players: players, months: months };
    }
    function shard(deviceId, store) {
        const rows = Object.keys(store || {}).map(id => store[id]);
        rows.sort((a, b) => (a.ts || 0) - (b.ts || 0) || String(a.id).localeCompare(String(b.id)));
        const CHUNK = 1800;
        if (rows.length <= CHUNK) {
            return [{ name: 'tcm-life-' + deviceId + '.json', body: { schema: 2, kind: 'life', deviceId: deviceId, entries: rows } }];
        }
        const names = [];
        const parts = [];
        for (let i = 0; i < rows.length; i += CHUNK) {
            const name = 'tcm-life-' + deviceId + '-p' + names.length + '.json';
            names.push(name);
            parts.push({ name: name, body: { schema: 2, kind: 'life', deviceId: deviceId, part: names.length - 1, entries: rows.slice(i, i + CHUNK) } });
        }
        parts.unshift({ name: 'tcm-life-' + deviceId + '.json', body: { schema: 2, kind: 'life-index', deviceId: deviceId, parts: names } });
        return parts;
    }
    function mergeFiles(files) {
        const store = {};
        Object.keys(files || {}).forEach(name => {
            if (name.indexOf('tcm-life-') !== 0) return;
            let parsed = files[name];
            if (typeof parsed === 'string') {
                try { parsed = JSON.parse(parsed); } catch (e) { return; }
            }
            if (!parsed || parsed.schema !== 2 || !Array.isArray(parsed.entries)) return;
            ingest(store, parsed.entries);
        });
        return store;
    }
    function query(key, fromTs, toTs, nanostamp) {
        const params = ['log=6263', 'limit=100', 'from=' + fromTs, 'key=' + encodeURIComponent(key)];
        if (nanostamp) params.push('nanostamp=' + encodeURIComponent(nanostamp));
        else params.push('to=' + toTs);
        return 'https://api.torn.com/v2/user/log?' + params.join('&');
    }
    return {
        listEntries: listEntries, nextPage: nextPage, normalize: normalize, ingest: ingest,
        aggregate: aggregate, shard: shard, mergeFiles: mergeFiles, query: query, statOf: statOf
    };
});
