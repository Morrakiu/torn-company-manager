/* Torn API client. Host is fixed to api.torn.com. Gameplay pages are never requested. */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.TCMTorn = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const HOST = 'api.torn.com';
    function assertApi(url) {
        const u = new URL(url);
        if (u.protocol !== 'https:' || u.host !== HOST) throw new Error('Blocked non-API host');
        return u.toString();
    }
    function classify(err) {
        const code = Number(err && err.code);
        if (code === 2) return { kind: 'auth', message: 'Torn rejected this API key (code 2). It is still only in this browser.' };
        if (code === 5) return { kind: 'retry', message: 'Torn rate limit (code 5). Wait, then retry. The key was not changed.' };
        if (code === 16 || code === 15) return { kind: 'access', message: 'This key cannot read user logs (code ' + code + '). Use a custom key that includes user → log, or Full Access. The key was not erased.' };
        if (code === -2 || code === -3 || code === 0) return { kind: 'retry', message: 'Torn did not answer. The key was not changed.' };
        return { kind: 'retry', message: (err && (err.msg || err.message)) || 'Torn API error. The key was not changed.' };
    }
    function createBudget(opts) {
        opts = opts || {};
        let limit = Math.max(1, Math.min(100, Number(opts.limit) || 40));
        const windowMs = Math.max(1000, Number(opts.windowMs) || 60000);
        const stamps = [];
        function waitMs(now) {
            const t = now == null ? Date.now() : now;
            while (stamps.length && t - stamps[0] >= windowMs) stamps.shift();
            if (stamps.length + 1e-9 < limit) return 0;
            return windowMs - (t - stamps[0]);
        }
        function take(now) {
            const wait = waitMs(now);
            if (wait > 0) return wait;
            stamps.push(now == null ? Date.now() : now);
            return 0;
        }
        function setLimit(n) {
            const v = Number(n);
            if (!isFinite(v) || v <= 0) return;
            limit = Math.min(100, v);
        }
        return { waitMs: waitMs, take: take, setLimit: setLimit, limit: function () { return limit; }, size: function () { return stamps.length; } };
    }
    function create(opts) {
        opts = opts || {};
        const fetchImpl = opts.fetch || (typeof fetch === 'function' ? fetch : null);
        let gap = opts.minGapMs != null ? Math.max(0, Number(opts.minGapMs)) : 1000;
        const budget = opts.budget || createBudget({ limit: opts.budgetPerMin || 60, windowMs: opts.budgetWindowMs || 60000 });
        let last = 0;
        let chain = Promise.resolve();
        async function once(url, attempt, source) {
            const safe = assertApi(url);
            const budgetWait = budget.waitMs();
            if (budgetWait) await new Promise(r => setTimeout(r, budgetWait));
            budget.take();
            const wait = Math.max(0, gap - (Date.now() - last));
            if (wait) await new Promise(r => setTimeout(r, wait));
            last = Date.now();
            let res;
            try {
                if (opts.onCall) opts.onCall(source || 'other');
                res = await fetchImpl(safe, { method: 'GET' });
            }
            catch (e) { throw { code: -2, message: 'Network error' }; }
            if (!res || res.status === 0) throw { code: -2, status: 0, message: 'Empty response' };
            let data = null;
            try { data = await res.json(); }
            catch (e) { throw { code: -1, status: res.status, message: 'Could not parse Torn' }; }
            if (data && data.error) {
                const code = Number(data.error.code);
                if (code === 5) {
                    if (opts.onLimited) opts.onLimited(attempt);
                    if (attempt < 4) {
                        await new Promise(r => setTimeout(r, Math.max(5000, gap * attempt)));
                        return once(url, attempt + 1, source);
                    }
                }
                throw { code: code, msg: data.error.error || '' };
            }
            return data;
        }
        function call(url, source) {
            const run = chain.then(() => once(url, 1, source));
            chain = run.catch(() => {});
            return run;
        }
        function setPace(gapMs, perMin) {
            const floor = Math.round(60000 / 100);
            gap = Math.max(floor, Math.round(Number(gapMs) || floor));
            if (perMin != null) budget.setLimit(Math.min(100, Number(perMin)));
        }
        return { call: call, assertApi: assertApi, classify: classify, budget: budget, setPace: setPace };
    }
    return { create: create, createBudget: createBudget, assertApi: assertApi, classify: classify, HOST: HOST };
});
