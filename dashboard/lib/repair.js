/* Repair for gist journals. A device that never wrote a train row must not
   delete it. Counts are unique log ids, not raw row length. */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.TCMRepair = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    function suspiciousLogRestores(J, journals) {
        const byPath = new Map();
        (journals || []).forEach(j => {
            ((j && j.ops) || []).forEach(op => {
                if (!op || !op.path || String(op.path).indexOf('log/') !== 0) return;
                if (!byPath.has(op.path)) byPath.set(op.path, []);
                byPath.get(op.path).push(op);
            });
        });
        const restores = [];
        for (const [path, ops] of byPath) {
            const maxes = J.maximal(ops).sort(J.cmp);
            const winner = maxes[maxes.length - 1];
            if (!winner || winner.op !== 'del') continue;
            if (ops.some(op => op.device === winner.device && op.op !== 'del')) continue;
            const sets = ops.filter(op => op.op !== 'del' && op.value);
            if (!sets.length) continue;
            sets.sort(J.cmp);
            restores.push({ path: path, op: 'set', value: J.clone(sets[sets.length - 1].value) });
        }
        return restores;
    }
    /* Only paths the local copy actually has. Never delete a remote train just because this device has not loaded it. */
    function localEdits(J, remoteFlat, localFlat) {
        const ops = [];
        Object.keys(localFlat || {}).forEach(path => {
            if (!remoteFlat || !Object.prototype.hasOwnProperty.call(remoteFlat, path) || !J.same(remoteFlat[path], localFlat[path])) {
                ops.push({ path: path, op: 'set', value: J.clone(localFlat[path]) });
            }
        });
        return ops;
    }
    function trainCounts(flat) {
        const seen = {};
        const byEmp = {};
        Object.keys(flat || {}).forEach(path => {
            if (path.indexOf('log/') !== 0) return;
            const row = flat[path];
            if (!row || typeof row !== 'object') return;
            const emp = decodeURIComponent((path.slice(4).split('/')[0]) || '');
            const key = row._logId ? ('id:' + row._logId) : (row.ts != null ? ('ts:' + row.ts) : path);
            const dedupe = String(emp) + '|' + key;
            if (seen[dedupe]) return;
            seen[dedupe] = 1;
            if (!byEmp[emp]) byEmp[emp] = { empId: String(emp), name: row.name || emp, trains: 0 };
            byEmp[emp].trains += 1;
            if (row.name) byEmp[emp].name = row.name;
        });
        return Object.keys(byEmp).map(id => byEmp[id]);
    }
    return { suspiciousLogRestores: suspiciousLogRestores, localEdits: localEdits, trainCounts: trainCounts };
});
