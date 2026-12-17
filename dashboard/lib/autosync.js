/* Dashboard auto-sync scheduler. Network work stays in the run callback.
   One tab holds the lock. Hidden tabs wait. */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.TCMAutoSync = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    function create(opts) {
        opts = opts || {};
        const nowFn = opts.now || function () { return Date.now(); };
        const setT = opts.setTimeout || function (fn, ms) { return setTimeout(fn, ms); };
        const clearT = opts.clearTimeout || function (id) { clearTimeout(id); };
        let timer = 0;
        let watchTimer = 0;
        let pushTimer = 0;
        let running = false;
        let failures = 0;
        let backoffUntil = 0;
        let last = null;
        function enabled() { return !opts.enabled || opts.enabled(); }
        function visible() { return !opts.visible || opts.visible(); }
        function online() { return !opts.online || opts.online(); }
        function intervalMs() { return Math.max(60000, Number(opts.intervalMs ? opts.intervalMs() : 180000) || 180000); }
        function watchMs() { return Math.max(10000, Number(opts.watchMs ? opts.watchMs() : 15000) || 15000); }
        function emit(kind, extra) {
            last = Object.assign({ kind: kind, at: nowFn() }, extra || {});
            if (opts.onStatus) opts.onStatus(last);
            return last;
        }
        function withLock(fn) {
            const locks = opts.locks;
            if (!locks || typeof locks.request !== 'function') return fn();
            return locks.request(opts.lockName || 'tcm-dash-sync', { ifAvailable: true }, function (lock) {
                if (!lock) return { skipped: 'peer' };
                return fn();
            });
        }
        async function once(reason, manual) {
            if (!manual && !enabled()) return emit('off');
            if (!online()) return emit('offline');
            if (!manual && !visible()) return emit('paused');
            if (!manual && reason !== 'gist' && nowFn() < backoffUntil) return emit('backoff', { until: backoffUntil });
            if (running) {
                if (reason === 'gist') armWatch();
                return emit('syncing', { reason: reason });
            }
            running = true;
            emit('syncing', { reason: reason });
            try {
                const result = await withLock(function () { return opts.run(reason); });
                running = false;
                if (result && result.skipped === 'peer') {
                    if (reason === 'gist') armWatch();
                    else armFull();
                    return emit('peer');
                }
                if (result && result.softError) {
                    failures = 0;
                    backoffUntil = 0;
                    if (reason === 'gist') armWatch();
                    else armFull();
                    return emit('error', { message: result.softError });
                }
                failures = 0;
                backoffUntil = 0;
                if (opts.channel && typeof opts.channel.postMessage === 'function') {
                    try { opts.channel.postMessage({ type: 'synced', at: nowFn() }); } catch (e) {}
                }
                if (reason === 'gist') armWatch();
                else armFull();
                return emit('synced', { reason: reason });
            } catch (err) {
                running = false;
                failures += 1;
                const code = Number(err && err.code);
                const base = (code === 5 ? 30000 : 15000) * Math.pow(2, Math.min(failures, 5) - 1);
                backoffUntil = nowFn() + Math.min(15 * 60 * 1000, base);
                if (reason === 'gist') armWatch();
                else armFull();
                emit('error', { until: backoffUntil, message: (err && (err.message || err.msg)) || 'Sync failed' });
                throw err;
            }
        }
        function armFull() {
            if (timer) clearT(timer);
            timer = 0;
            if (!enabled() || !visible()) return;
            const wait = Math.max(intervalMs(), backoffUntil - nowFn());
            timer = setT(function () { once('interval').catch(function () {}); }, wait);
        }
        function armWatch() {
            if (watchTimer) clearT(watchTimer);
            watchTimer = 0;
            if (!enabled() || !visible()) return;
            const wait = watchMs();
            watchTimer = setT(function () { once('gist').catch(function () {}); }, wait);
        }
        function arm() {
            if (!enabled() || !visible()) {
                if (timer) clearT(timer);
                if (watchTimer) clearT(watchTimer);
                timer = 0;
                watchTimer = 0;
                return;
            }
            armWatch();
            armFull();
        }
        function kick(reason) {
            once(reason).catch(function () {});
        }
        function schedulePush() {
            if (!enabled()) return;
            if (pushTimer) clearT(pushTimer);
            pushTimer = setT(function () {
                pushTimer = 0;
                once('edit', true).catch(function () {});
            }, Math.max(500, Number(opts.pushDelayMs) || 5000));
        }
        if (opts.channel && typeof opts.channel.addEventListener === 'function') {
            opts.channel.addEventListener('message', function (ev) {
                const data = ev && (ev.data || ev);
                if (data && data.type === 'synced' && opts.onPeer) opts.onPeer(data);
            });
        }
        function start() {
            kick('open');
            arm();
        }
        function stop() {
            if (timer) clearT(timer);
            if (watchTimer) clearT(watchTimer);
            timer = 0;
            watchTimer = 0;
        }
        return {
            start: start, stop: stop, arm: arm, kick: kick, once: once, schedulePush: schedulePush,
            state: function () { return { failures: failures, backoffUntil: backoffUntil, last: last, running: running }; }
        };
    }
    return { create: create };
});
