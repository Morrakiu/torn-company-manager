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
    function explicitDirector(data) {
        if (!data) return null;
        const raw = data.director || data.sender || data.trainer;
        if (raw && typeof raw === 'object') {
            const id = String(raw.id || raw.user_id || '');
            if (!id) return null;
            return { id: id, name: raw.name || data.director_name || '', source: 'log' };
        }
        if (raw != null && String(raw) !== '' && String(raw) !== '0') {
            return { id: String(raw), name: data.director_name || data.sender_name || '', source: 'log' };
        }
        return null;
    }
    function normalize(entry, owner) {
        if (!entry) return null;
        const already = entry.empId && entry.id && !entry.data && !entry.timestamp;
        if (already) return fillOwner(entry, owner);
        const empId = String((entry.data && (entry.data.receiver || entry.data.employee)) || entry.empId || '');
        const id = String(entry.id || entry._logId || '');
        const ts = Number(entry.timestamp || entry.ts || 0);
        if (!empId || !id || !ts) return null;
        const stats = statOf(entry);
        const named = (entry.data && entry.data.receiver_name) || '';
        const directed = explicitDirector(entry.data) || (entry.directorId ? { id: String(entry.directorId), name: entry.directorName || '', source: entry.directorSource || 'log' } : null);
        const row = {
            id: id,
            empId: empId,
            name: named || entry.name || '',
            nameAt: named || entry.nameAt || '',
            ts: ts,
            man: stats.man,
            int: stats.int,
            end: stats.end,
            company: entry.data && entry.data.company != null ? String(entry.data.company) : (entry.company || '')
        };
        return fillOwner(Object.assign(row, directed ? { directorId: directed.id, directorName: directed.name, directorSource: directed.source } : {}), owner);
    }
    function fillOwner(row, owner) {
        const next = Object.assign({}, row);
        if (!next.directorId && owner && owner.id) {
            next.directorId = String(owner.id);
            next.directorName = owner.name || '';
            next.directorSource = owner.source || 'key-owner';
        }
        return next;
    }
    function ingest(store, rows, owner) {
        const bag = store || {};
        let added = 0;
        (rows || []).forEach(row => {
            const n = normalize(row, owner);
            if (!n) return;
            const prev = bag[n.id];
            if (!prev) { bag[n.id] = n; added++; return; }
            if (!prev.directorId && n.directorId) {
                prev.directorId = n.directorId;
                prev.directorName = n.directorName || '';
                prev.directorSource = n.directorSource || '';
                added++;
            } else if (prev.directorId && n.directorId && prev.directorId !== n.directorId) {
                const alt = n.id + '|' + n.directorId;
                if (!bag[alt]) { bag[alt] = n; added++; }
            }
            if (!prev.nameAt && n.nameAt) prev.nameAt = n.nameAt;
            if (n.name && !prev.name) prev.name = n.name;
        });
        return { store: bag, added: added };
    }
    function aggregate(store, opts) {
        opts = opts || {};
        const from = opts.from ? Date.parse(opts.from) : 0;
        const to = opts.to ? Date.parse(opts.to) + 86400000 : Infinity;
        const emp = opts.empId ? String(opts.empId) : '';
        const stat = opts.stat || '';
        const director = opts.directorId ? String(opts.directorId) : '';
        const current = opts.currentIds || null;
        const names = opts.names || {};
        const byEmp = {};
        const byMonth = {};
        let total = 0;
        Object.keys(store || {}).forEach(id => {
            const row = store[id];
            const ms = (Number(row.ts) > 100000000000 ? Number(row.ts) : Number(row.ts) * 1000);
            if (ms < from || ms >= to) return;
            if (emp && row.empId !== emp) return;
            if (director && String(row.directorId || '') !== director) return;
            const dominant = row.man >= row.int && row.man >= row.end ? 'man' : (row.int >= row.end ? 'int' : 'end');
            if (stat && dominant !== stat && !(row[stat] > 0)) return;
            if (!byEmp[row.empId]) byEmp[row.empId] = { empId: row.empId, name: displayName(row, names), nameAt: row.nameAt || '', trains: 0, man: 0, int: 0, end: 0, first: ms, last: ms, former: false };
            const rec = byEmp[row.empId];
            rec.trains += 1;
            rec.man += row.man || 0;
            rec.int += row.int || 0;
            rec.end += row.end || 0;
            if (displayName(row, names)) rec.name = displayName(row, names);
            if (ms < rec.first) rec.first = ms;
            if (ms > rec.last) rec.last = ms;
            rec.former = !!(current && !current[row.empId]);
            const month = new Date(ms).toISOString().slice(0, 7);
            byMonth[month] = (byMonth[month] || 0) + 1;
            total += 1;
        });
        const players = Object.keys(byEmp).map(k => byEmp[k]).sort((a, b) => b.trains - a.trains || a.name.localeCompare(b.name));
        const months = Object.keys(byMonth).sort().map(m => ({ month: m, trains: byMonth[m] }));
        return { total: total, players: players, months: months, rows: Object.keys(store || {}).map(id => store[id]).filter(row => {
            const ms = (Number(row.ts) > 100000000000 ? Number(row.ts) : Number(row.ts) * 1000);
            if (ms < from || ms >= to) return false;
            if (emp && row.empId !== emp) return false;
            if (director && String(row.directorId || '') !== director) return false;
            return true;
        }) };
    }
    function displayName(row, names) {
        const rec = names && names[row.empId];
        const current = (rec && rec.current) || '';
        const at = row.nameAt || (rec && rec.at) || row.name || '';
        if (current && at && current !== at) return current + ' (was ' + at + ')';
        return current || at || row.empId;
    }
    function rememberName(cache, id, current, at) {
        if (!id) return cache;
        const rec = cache[id] || { current: '', at: '' };
        if (current) rec.current = current;
        if (at && !rec.at) rec.at = at;
        cache[id] = rec;
        return cache;
    }
    function nameFromProfile(data) {
        if (!data || data.error) return '';
        if (typeof data.name === 'string' && data.name) return data.name;
        if (data.profile && data.profile.name) return data.profile.name;
        return '';
    }
    function missingNameIds(store, names, employees) {
        const need = {};
        Object.keys(store || {}).forEach(id => {
            const row = store[id];
            const known = names && names[row.empId] && names[row.empId].current;
            const roster = employees && employees[row.empId] && employees[row.empId].name;
            if (!known && !roster) need[row.empId] = true;
        });
        return Object.keys(need);
    }
    function shard(deviceId, store, opts) {
        const rows = Object.keys(store || {}).map(id => store[id]);
        rows.sort((a, b) => (a.ts || 0) - (b.ts || 0) || String(a.id).localeCompare(String(b.id)));
        const CHUNK = 1800;
        if (rows.length <= CHUNK) {
            return [{ name: 'tcm-life-' + deviceId + '.json', body: { schema: 2, kind: 'life', deviceId: deviceId, ownerId: (opts && opts.ownerId) || '', ownerName: (opts && opts.ownerName) || '', entries: rows } }];
        }
        const names = [];
        const parts = [];
        for (let i = 0; i < rows.length; i += CHUNK) {
            const name = 'tcm-life-' + deviceId + '-p' + names.length + '.json';
            names.push(name);
            parts.push({ name: name, body: { schema: 2, kind: 'life', deviceId: deviceId, ownerId: (opts && opts.ownerId) || '', ownerName: (opts && opts.ownerName) || '', part: names.length - 1, entries: rows.slice(i, i + CHUNK) } });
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
            const owner = parsed.ownerId ? { id: String(parsed.ownerId), name: parsed.ownerName || '', source: 'file-owner' } : null;
            ingest(store, parsed.entries, owner);
        });
        return store;
    }
    function mergeNames(files) {
        const names = {};
        Object.keys(files || {}).forEach(name => {
            if (name.indexOf('tcm-names-') !== 0) return;
            let parsed = files[name];
            if (typeof parsed === 'string') {
                try { parsed = JSON.parse(parsed); } catch (e) { return; }
            }
            if (!parsed || parsed.schema !== 2 || !parsed.names) return;
            Object.keys(parsed.names).forEach(id => {
                const row = parsed.names[id] || {};
                rememberName(names, id, row.current || '', row.at || '');
                if (row.current) names[id].current = names[id].current || row.current;
            });
        });
        return names;
    }
    function namesFile(deviceId, names) {
        return { name: 'tcm-names-' + deviceId + '.json', body: { schema: 2, kind: 'names', deviceId: deviceId, names: names || {} } };
    }
    function query(key, fromTs, toTs, nanostamp) {
        const params = ['log=6263', 'limit=100', 'from=' + fromTs, 'key=' + encodeURIComponent(key)];
        if (nanostamp) params.push('nanostamp=' + encodeURIComponent(nanostamp));
        else params.push('to=' + toTs);
        return 'https://api.torn.com/v2/user/log?' + params.join('&');
    }
    return {
        listEntries: listEntries, nextPage: nextPage, normalize: normalize, ingest: ingest,
        aggregate: aggregate, shard: shard, mergeFiles: mergeFiles, query: query, statOf: statOf,
        displayName: displayName, rememberName: rememberName, nameFromProfile: nameFromProfile,
        missingNameIds: missingNameIds, explicitDirector: explicitDirector, mergeNames: mergeNames, namesFile: namesFile
    };
});
