/* Pure coverage planner for Torn log 6263. No network. */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.TCMCoverage = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    function num(v) { const n = Number(v); return isFinite(n) ? n : 0; }
    function fresh() { return { ranges: [], open: null, historyDone: false, newest: 0 }; }
    function mergeRanges(ranges) {
        const sorted = (ranges || []).map(r => ({ from: num(r.from), to: num(r.to) })).filter(r => r.to > r.from).sort((a, b) => a.from - b.from || a.to - b.to);
        const out = [];
        sorted.forEach(r => {
            const last = out[out.length - 1];
            if (!last || r.from > last.to) out.push({ from: r.from, to: r.to });
            else if (r.to > last.to) last.to = r.to;
        });
        return out;
    }
    function planLogJobs(coverage, now, overlapSec) {
        const cov = coverage || fresh();
        const nowTs = num(now);
        const overlap = Math.max(0, num(overlapSec) || 86400);
        const jobs = [];
        if (cov.open && cov.open.complete === false) {
            jobs.push({
                reason: 'resume',
                from: num(cov.open.from),
                to: num(cov.open.to) || nowTs,
                cursorTo: cov.open.cursorTo == null ? null : num(cov.open.cursorTo),
                nanostamp: cov.open.nanostamp || ''
            });
        }
        const ranges = mergeRanges(cov.ranges);
        const newest = ranges.reduce((m, r) => Math.max(m, r.to), num(cov.newest));
        if (!ranges.length && !cov.open) jobs.push({ reason: 'full', from: 0, to: nowTs, cursorTo: null, nanostamp: '' });
        if (newest > 0 && nowTs > newest) {
            jobs.push({ reason: 'incremental', from: Math.max(0, newest - overlap), to: nowTs, cursorTo: null, nanostamp: '' });
        }
        for (let i = 0; i < ranges.length - 1; i++) {
            if (ranges[i + 1].from > ranges[i].to) jobs.push({ reason: 'gap', from: ranges[i].to, to: ranges[i + 1].from, cursorTo: null, nanostamp: '' });
        }
        if (!cov.historyDone && ranges.length && ranges[0].from > 0) {
            jobs.push({ reason: 'gap', from: 0, to: ranges[0].from, cursorTo: null, nanostamp: '' });
        }
        const seen = {};
        return jobs.filter(job => {
            const key = job.reason + ':' + job.from + ':' + job.to + ':' + (job.nanostamp || '');
            if (seen[key]) return false;
            seen[key] = 1;
            return job.to > job.from || job.reason === 'resume';
        });
    }
    function noteCoverage(coverage, job, info) {
        const cov = {
            ranges: mergeRanges((coverage && coverage.ranges) || []),
            open: null,
            historyDone: !!(coverage && coverage.historyDone),
            newest: num(coverage && coverage.newest)
        };
        info = info || {};
        const from = num(job && job.from);
        const to = num(job && job.to);
        if (info.interrupted) {
            cov.open = { complete: false, from: from, to: to, cursorTo: info.cursorTo == null ? null : info.cursorTo, nanostamp: info.nanostamp || '', oldest: info.oldest == null ? null : info.oldest };
            if (info.oldest != null && num(info.oldest) < to) cov.ranges = mergeRanges(cov.ranges.concat([{ from: num(info.oldest), to: to }]));
        } else {
            cov.ranges = mergeRanges(cov.ranges.concat([{ from: from, to: to }]));
            if (from <= 0) cov.historyDone = true;
        }
        if (info.newest) cov.newest = Math.max(cov.newest, num(info.newest));
        const top = cov.ranges.reduce((m, r) => Math.max(m, r.to), 0);
        if (top > cov.newest) cov.newest = top;
        return cov;
    }
    return { fresh: fresh, mergeRanges: mergeRanges, planLogJobs: planLogJobs, noteCoverage: noteCoverage };
});
