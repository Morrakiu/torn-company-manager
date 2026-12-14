/* Variable-speed log sync. Catch-up uses the userscript's apiRateLimit.
   Verification is exactly 25% of that rate. Neither exceeds 100 calls a minute. */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.TCMSpeed = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const DEFAULT_PER_MIN = 60;
    const MIN_PER_MIN = 10;
    const HARD_CAP = 100;
    function clampRate(value) {
        const n = parseInt(value, 10);
        const raw = (isFinite(n) && n > 0) ? n : DEFAULT_PER_MIN;
        return Math.max(MIN_PER_MIN, Math.min(HARD_CAP, raw));
    }
    function rates(value) {
        const maxPerMin = clampRate(value);
        const verifyPerMin = maxPerMin * 0.25;
        return {
            maxPerMin: maxPerMin,
            verifyPerMin: verifyPerMin,
            catchUpGapMs: Math.round(60000 / maxPerMin),
            verifyGapMs: Math.round(60000 / verifyPerMin),
            hardCap: HARD_CAP
        };
    }
    function hashRows(rows) {
        const parts = (rows || []).map(r => [r.id, r.ts, r.empId, r.man || 0, r.int || 0, r.end || 0].join(':')).sort();
        let h = 5381;
        const s = parts.join('|');
        for (let i = 0; i < s.length; i++) h = ((h << 5) + h) ^ s.charCodeAt(i);
        return (h >>> 0).toString(16) + ':' + parts.length;
    }
    function fresh() { return { ranges: [], open: null, historyDone: false, newest: 0, discrepancies: [], throttledUntil: 0, ownerId: '' }; }
    function fromLegacy(coverage) {
        if (!coverage) return fresh();
        if (coverage.ranges && coverage.ranges[0] && coverage.ranges[0].state) return coverage;
        const book = fresh();
        book.open = coverage.open || null;
        book.historyDone = !!coverage.historyDone;
        book.newest = Number(coverage.newest) || 0;
        book.ranges = (coverage.ranges || []).map(r => ({
            id: r.from + ':' + r.to, from: r.from, to: r.to, state: 'fetched', hash: '', count: 0, fetchedAt: '', verifiedAt: '', method: '', discrepancy: null
        }));
        return book;
    }
    function coveredEnd(book) {
        return (book.ranges || []).reduce((m, r) => Math.max(m, Number(r.to) || 0), Number(book.newest) || 0);
    }
    function catchUpJobs(book, now) {
        const jobs = [];
        const b = book || fresh();
        const nowTs = Number(now) || 0;
        if (b.open && b.open.complete === false) {
            jobs.push({ reason: 'resume', phase: 'catchup', from: Number(b.open.from) || 0, to: Number(b.open.to) || nowTs, cursorTo: b.open.cursorTo, nanostamp: b.open.nanostamp || '' });
        }
        const ranges = (b.ranges || []).slice().sort((a, c) => a.from - c.from || a.to - c.to);
        if (!ranges.length && !b.open) jobs.push({ reason: 'full', phase: 'catchup', from: 0, to: nowTs, cursorTo: null, nanostamp: '' });
        const newest = coveredEnd(b);
        if (newest > 0 && nowTs > newest) jobs.push({ reason: 'incremental', phase: 'catchup', from: newest, to: nowTs, cursorTo: null, nanostamp: '' });
        for (let i = 0; i < ranges.length - 1; i++) {
            if (ranges[i + 1].from > ranges[i].to) jobs.push({ reason: 'gap', phase: 'catchup', from: ranges[i].to, to: ranges[i + 1].from, cursorTo: null, nanostamp: '' });
        }
        if (!b.historyDone && ranges.length && ranges[0].from > 0) jobs.push({ reason: 'gap', phase: 'catchup', from: 0, to: ranges[0].from, cursorTo: null, nanostamp: '' });
        return jobs.filter(job => job.to > job.from || job.reason === 'resume');
    }
    function verifyJobs(book, force) {
        return (book.ranges || []).filter(r => force || r.state === 'fetched' || r.state === 'dirty').sort((a, b) => a.from - b.from).map(r => ({
            reason: 'verify', phase: 'verify', from: r.from, to: r.to, rangeId: r.id, cursorTo: null, nanostamp: ''
        }));
    }
    function phase(book, now) {
        if (catchUpJobs(book, now).length) return 'catchup';
        if (verifyJobs(book, false).length) return 'verify';
        return 'idle';
    }
    function nextJob(book, now, opts) {
        opts = opts || {};
        const catchUp = catchUpJobs(book, now);
        if (catchUp.length && !opts.verifyOnly) return catchUp[0];
        const checks = verifyJobs(book, !!opts.force);
        return checks[0] || null;
    }
    function paceFor(book, now, setting) {
        const r = rates(setting);
        const throttled = book && book.throttledUntil && now < book.throttledUntil;
        const mode = throttled ? 'verify' : phase(book, Math.floor(now / 1000));
        if (mode === 'verify' || throttled) return { gapMs: r.verifyGapMs, perMin: r.verifyPerMin, phase: throttled ? 'catchup' : mode, throttled: !!throttled };
        if (mode === 'idle') return { gapMs: r.verifyGapMs, perMin: r.verifyPerMin, phase: 'idle', throttled: false };
        return { gapMs: r.catchUpGapMs, perMin: r.maxPerMin, phase: 'catchup', throttled: false };
    }
    function noteRateLimit(book, now, gapMs) {
        const next = Object.assign(fresh(), book || {});
        next.ranges = (book && book.ranges) || [];
        next.discrepancies = (book && book.discrepancies) || [];
        next.throttledUntil = now + Math.max(5000, Number(gapMs) || 5000);
        return next;
    }
    function upsert(book, range) {
        const next = Object.assign(fresh(), book || {});
        next.ranges = (book && book.ranges || []).filter(r => r.id !== range.id);
        next.ranges.push(range);
        next.ranges.sort((a, b) => a.from - b.from);
        next.discrepancies = (book && book.discrepancies) || [];
        next.open = book && book.open || null;
        next.historyDone = !!(book && book.historyDone);
        next.newest = Math.max(Number(book && book.newest) || 0, range.to || 0);
        next.throttledUntil = book && book.throttledUntil || 0;
        next.ownerId = (book && book.ownerId) || '';
        if (range.from <= 0) next.historyDone = true;
        return next;
    }
    function noteFetched(book, from, to, rows, when) {
        let start = Number(from) || 0;
        const stamps = (rows || []).map(r => Number(r && r.ts) || 0).filter(ts => ts > 0);
        if (start <= 0 && stamps.length) start = Math.min.apply(null, stamps);
        const range = {
            id: start + ':' + to, from: start, to: to, state: 'fetched', hash: hashRows(rows), count: (rows || []).length,
            fetchedAt: when || '', verifiedAt: '', method: '', discrepancy: null,
            ids: (rows || []).map(r => r && r.id).filter(Boolean)
        };
        const next = upsert(book, range);
        next.open = null;
        if (Number(from) <= 0) next.historyDone = true;
        return next;
    }
    function noteInterrupted(book, job, info) {
        let next = Object.assign(fresh(), book || {});
        next.ranges = (book && book.ranges) || [];
        next.discrepancies = (book && book.discrepancies) || [];
        next.historyDone = !!(book && book.historyDone);
        next.newest = Number(book && book.newest) || 0;
        next.throttledUntil = book && book.throttledUntil || 0;
        next.ownerId = (book && book.ownerId) || '';
        info = info || {};
        if (info.oldest != null && Number(info.oldest) < Number(job.to)) {
            next = noteFetched(next, Number(info.oldest), Number(job.to), info.rows || [], info.when || '');
        }
        next.open = { complete: false, from: job.from, to: job.to, cursorTo: info.cursorTo, nanostamp: info.nanostamp || '' };
        return next;
    }
    function verify(book, rangeId, freshRows, when) {
        const range = (book.ranges || []).find(r => r.id === rangeId);
        const remoteHash = hashRows(freshRows);
        if (!range) return { book: book, matched: false, added: freshRows || [] };
        if (range.hash && range.hash === remoteHash) {
            const verified = Object.assign({}, range, { state: 'verified', verifiedAt: when || '', method: 're-fetch-match', discrepancy: null });
            return { book: upsert(book, verified), matched: true, added: [] };
        }
        const localIds = {};
        (range.ids || []).forEach(id => { localIds[id] = 1; });
        const added = (freshRows || []).filter(r => r && r.id && !localIds[r.id]);
        const discrepancy = { at: when || '', rangeId: rangeId, localHash: range.hash || '', remoteHash: remoteHash, localCount: range.count || 0, remoteCount: (freshRows || []).length, added: added.map(r => r.id) };
        const dirty = Object.assign({}, range, {
            state: 'dirty', hash: remoteHash, count: (freshRows || []).length, method: '', verifiedAt: '',
            ids: (freshRows || []).map(r => r.id), discrepancy: discrepancy
        });
        const next = upsert(book, dirty);
        next.discrepancies = (next.discrepancies || []).concat([discrepancy]);
        return { book: next, matched: false, added: freshRows || [] };
    }
    function rememberIds(book, rangeId, rows) {
        const range = (book.ranges || []).find(r => r.id === rangeId);
        if (!range) return book;
        return upsert(book, Object.assign({}, range, { ids: (rows || []).map(r => r.id) }));
    }
    function acceptPeer(book, claim) {
        if (!claim || claim.state !== 'verified') return book;
        const range = (book.ranges || []).find(r => r.from === claim.from && r.to === claim.to);
        if (!range || range.state === 'verified') return book;
        if (!range.hash || range.hash !== claim.hash) return book;
        return upsert(book, Object.assign({}, range, { state: 'verified', verifiedAt: claim.verifiedAt || '', method: 'peer-hash', discrepancy: null }));
    }
    function mergeClaims(book, files, ownerId) {
        let next = book || fresh();
        Object.keys(files || {}).forEach(name => {
            if (name.indexOf('tcm-verify-') !== 0) return;
            let parsed = files[name];
            if (typeof parsed === 'string') { try { parsed = JSON.parse(parsed); } catch (e) { return; } }
            if (!parsed || parsed.schema !== 2 || parsed.kind !== 'verify') return;
            if (ownerId && parsed.ownerId && String(parsed.ownerId) !== String(ownerId)) return;
            (parsed.ranges || []).forEach(claim => { next = acceptPeer(next, claim); });
        });
        return next;
    }
    function verifyFile(deviceId, ownerId, book) {
        const ranges = (book && book.ranges || []).filter(r => r.state === 'verified').map(r => ({
            from: r.from, to: r.to, state: 'verified', hash: r.hash, count: r.count, verifiedAt: r.verifiedAt, method: r.method
        }));
        return { name: 'tcm-verify-' + deviceId + '.json', body: { schema: 2, kind: 'verify', deviceId: deviceId, ownerId: ownerId || '', ranges: ranges } };
    }
    function timeline(book, now) {
        const end = Math.max(Number(now) || 0, coveredEnd(book));
        const start = (book.ranges || []).reduce((m, r) => Math.min(m, r.from), end);
        const segs = [];
        const ranges = (book.ranges || []).slice().sort((a, b) => a.from - b.from);
        let cursor = start;
        ranges.forEach(r => {
            if (r.from > cursor) segs.push({ from: cursor, to: r.from, state: 'missing' });
            segs.push({ from: r.from, to: r.to, state: r.state || 'fetched' });
            cursor = Math.max(cursor, r.to);
        });
        if (cursor < end) segs.push({ from: cursor, to: end, state: 'missing' });
        return segs.filter(s => s.to > s.from);
    }
    function etaMinutes(book, now, perMin) {
        const rate = Math.max(0.1, Number(perMin) || 1);
        const jobs = catchUpJobs(book, now).length + verifyJobs(book, false).length;
        if (!jobs) return 0;
        return Math.ceil(jobs / rate);
    }
    function clampLeadingEmpty(book, rows) {
        const stamps = (rows || []).map(r => Number(r && r.ts) || 0).filter(ts => ts > 0);
        if (!stamps.length) return book || fresh();
        const oldest = Math.min.apply(null, stamps);
        const source = book || fresh();
        if (!(source.ranges || []).some(r => Number(r.from) <= 0 && Number(r.to) > oldest)) return source;
        const next = Object.assign(fresh(), source);
        next.ranges = (source.ranges || []).map(r => {
            if (Number(r.from) > 0 || Number(r.to) <= oldest) return r;
            const from = oldest;
            return Object.assign({}, r, { from: from, id: from + ':' + r.to });
        });
        next.historyDone = true;
        next.discrepancies = source.discrepancies || [];
        next.open = source.open || null;
        next.newest = source.newest || 0;
        next.throttledUntil = source.throttledUntil || 0;
        next.ownerId = source.ownerId || '';
        return next;
    }
    function statusAt(book, ts) {
        const row = (book && book.ranges || []).find(r => ts >= r.from && ts < r.to);
        return row ? row.state : 'unfetched';
    }
    return {
        DEFAULT_PER_MIN: DEFAULT_PER_MIN, HARD_CAP: HARD_CAP, clampRate: clampRate, rates: rates, hashRows: hashRows,
        fresh: fresh, fromLegacy: fromLegacy, phase: phase, nextJob: nextJob, catchUpJobs: catchUpJobs,
        paceFor: paceFor, noteRateLimit: noteRateLimit, noteFetched: noteFetched, noteInterrupted: noteInterrupted,
        verify: verify, rememberIds: rememberIds, acceptPeer: acceptPeer, mergeClaims: mergeClaims, verifyFile: verifyFile,
        timeline: timeline, etaMinutes: etaMinutes, statusAt: statusAt, clampLeadingEmpty: clampLeadingEmpty
    };
});
