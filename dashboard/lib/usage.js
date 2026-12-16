/* Torn API usage meter. Timestamps and sources only. No keys, tokens, or URLs. */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.TCMUsage = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const CAP = 100;
    const SOURCES = ['catchup', 'verify', 'names', 'other', 'script'];
    function dayKey(now) { return new Date(now || Date.now()).toISOString().slice(0, 10); }
    function fresh() { return { stamps: [], day: '', dashToday: 0, scriptToday: 0, scriptAt: '' }; }
    function trim(bag, now) {
        const t = now || Date.now();
        const next = bag || fresh();
        next.stamps = (next.stamps || []).filter(s => s && t - Number(s.t) < 180000 && SOURCES.indexOf(s.s) >= 0);
        if (next.day !== dayKey(t)) {
            next.day = dayKey(t);
            next.dashToday = 0;
        }
        return next;
    }
    function note(bag, source, now) {
        const t = now || Date.now();
        const src = SOURCES.indexOf(source) >= 0 ? source : 'other';
        const next = trim(bag, t);
        next.stamps.push({ t: t, s: src });
        if (src !== 'script') next.dashToday = (Number(next.dashToday) || 0) + 1;
        return next;
    }
    function mergeScript(bag, files, now) {
        const t = now || Date.now();
        const next = trim(bag, t);
        next.stamps = next.stamps.filter(s => s.s !== 'script');
        next.scriptToday = 0;
        next.scriptAt = '';
        Object.keys(files || {}).forEach(name => {
            if (name.indexOf('tcm-usage-') !== 0) return;
            let parsed = files[name];
            if (typeof parsed === 'string') { try { parsed = JSON.parse(parsed); } catch (e) { return; } }
            if (!parsed || parsed.schema !== 2 || parsed.kind !== 'usage') return;
            (parsed.stamps || []).forEach(stamp => {
                const when = Number(stamp && stamp.t != null ? stamp.t : stamp) || 0;
                if (when && t - when < 180000) next.stamps.push({ t: when, s: 'script' });
            });
            if (parsed.day === dayKey(t)) next.scriptToday += Number(parsed.today) || 0;
            if (parsed.at && (!next.scriptAt || parsed.at > next.scriptAt)) next.scriptAt = parsed.at;
        });
        return next;
    }
    function scriptFile(deviceId, bag, now) {
        const t = now || Date.now();
        const src = bag || { day: dayKey(t), today: 0, stamps: [] };
        return {
            schema: 2, kind: 'usage', deviceId: deviceId, at: new Date(t).toISOString(),
            day: src.day || dayKey(t), today: Number(src.today) || 0,
            stamps: (src.stamps || []).filter(stamp => t - Number(stamp) < 180000)
        };
    }
    function summarize(bag, now) {
        const t = now || Date.now();
        const rows = trim(bag, t).stamps.filter(s => t - s.t < 60000);
        const by = { catchup: 0, verify: 0, names: 0, other: 0, script: 0 };
        rows.forEach(s => { by[s.s] = (by[s.s] || 0) + 1; });
        const minute = rows.length;
        return {
            minute: minute,
            cap: CAP,
            pct: Math.min(100, Math.round((minute / CAP) * 1000) / 10),
            color: minute >= 90 ? 'bad' : (minute >= 70 ? 'warn' : 'ok'),
            by: by,
            dashToday: Number(bag && bag.dashToday) || 0,
            scriptToday: Number(bag && bag.scriptToday) || 0,
            today: (Number(bag && bag.dashToday) || 0) + (Number(bag && bag.scriptToday) || 0),
            scriptAt: (bag && bag.scriptAt) || ''
        };
    }
    return { CAP: CAP, SOURCES: SOURCES, fresh: fresh, note: note, trim: trim, mergeScript: mergeScript, scriptFile: scriptFile, summarize: summarize, dayKey: dayKey };
});
