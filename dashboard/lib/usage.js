/* Script Torn API usage meter. Timestamps, device totals, and the current
   script task only. No keys, tokens, or URLs. Dashboard calls are ignored. */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.TCMUsage = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const CAP = 100;
    const TASK_STALE_MS = 90000;
    function dayKey(now) { return new Date(now || Date.now()).toISOString().slice(0, 10); }
    function fresh() { return { stamps: [], day: '', scriptToday: 0, scriptAt: '', tasks: [], devices: 0 }; }
    function trim(bag, now) {
        const t = now || Date.now();
        const next = bag || fresh();
        next.stamps = (next.stamps || []).filter(s => s && t - Number(s.t != null ? s.t : s) < 180000);
        next.stamps = next.stamps.map(s => ({ t: Number(s.t != null ? s.t : s) || 0, s: 'script' })).filter(s => s.t);
        if (next.day !== dayKey(t)) {
            next.day = dayKey(t);
            next.scriptToday = Number(next.scriptToday) || 0;
        }
        next.tasks = (next.tasks || []).filter(row => row && row.task && t - Number(row.taskAt || 0) < TASK_STALE_MS);
        next.devices = Number(next.devices) || 0;
        return next;
    }
    function note(bag, source, now) {
        return trim(bag, now);
    }
    function parseFile(raw) {
        let parsed = raw;
        if (typeof parsed === 'string') { try { parsed = JSON.parse(parsed); } catch (e) { return null; } }
        if (!parsed || parsed.schema !== 2 || parsed.kind !== 'usage') return null;
        return parsed;
    }
    function mergeScript(bag, files, now) {
        const t = now || Date.now();
        const next = trim(fresh(), t);
        next.scriptToday = 0;
        next.scriptAt = '';
        next.tasks = [];
        next.devices = 0;
        Object.keys(files || {}).forEach(name => {
            if (name.indexOf('tcm-usage-') !== 0) return;
            const parsed = parseFile(files[name]);
            if (!parsed) return;
            next.devices += 1;
            (parsed.stamps || []).forEach(stamp => {
                const when = Number(stamp && stamp.t != null ? stamp.t : stamp) || 0;
                if (when && t - when < 180000) next.stamps.push({ t: when, s: 'script' });
            });
            if (parsed.day === dayKey(t)) next.scriptToday += Number(parsed.today) || 0;
            if (parsed.at && (!next.scriptAt || parsed.at > next.scriptAt)) next.scriptAt = parsed.at;
            const task = String(parsed.task || '').trim();
            const taskAt = Number(parsed.taskAt) || Date.parse(parsed.at || '') || 0;
            if (task && taskAt && t - taskAt < TASK_STALE_MS) {
                next.tasks.push({
                    deviceId: String(parsed.deviceId || name.replace(/^tcm-usage-/, '').replace(/\.json$/, '')),
                    task: task.slice(0, 80),
                    taskAt: taskAt
                });
            }
        });
        next.tasks.sort((a, b) => (b.taskAt - a.taskAt) || String(a.deviceId).localeCompare(String(b.deviceId)));
        return next;
    }
    function scriptFile(deviceId, bag, now) {
        const t = now || Date.now();
        const src = bag || { day: dayKey(t), today: 0, stamps: [], task: '', taskAt: 0 };
        const task = String(src.task || '').trim().slice(0, 80);
        return {
            schema: 2, kind: 'usage', deviceId: deviceId, at: new Date(t).toISOString(),
            day: src.day || dayKey(t), today: Number(src.today) || 0,
            stamps: (src.stamps || []).filter(stamp => t - Number(stamp) < 180000),
            task: task,
            taskAt: task ? (Number(src.taskAt) || t) : 0
        };
    }
    function summarize(bag, now) {
        const t = now || Date.now();
        const trimmed = trim(bag, t);
        const rows = trimmed.stamps.filter(s => t - s.t < 60000);
        const minute = rows.length;
        const tasks = trimmed.tasks || [];
        const task = tasks.length === 1 ? tasks[0].task : (tasks.length > 1 ? (tasks.length + ' tasks') : '');
        return {
            minute: minute,
            cap: CAP,
            pct: Math.min(100, Math.round((minute / CAP) * 1000) / 10),
            color: minute >= 90 ? 'bad' : (minute >= 70 ? 'warn' : 'ok'),
            scriptToday: Number(trimmed.scriptToday) || 0,
            today: Number(trimmed.scriptToday) || 0,
            scriptAt: trimmed.scriptAt || '',
            devices: Number(trimmed.devices) || 0,
            tasks: tasks,
            task: task
        };
    }
    return {
        CAP: CAP, TASK_STALE_MS: TASK_STALE_MS, fresh: fresh, note: note, trim: trim,
        mergeScript: mergeScript, scriptFile: scriptFile, summarize: summarize, dayKey: dayKey
    };
});
