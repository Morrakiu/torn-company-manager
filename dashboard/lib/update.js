/* Decides when a cached dashboard should reload. No network. */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.TCMUpdate = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    function isFreshShell(url) {
        let path = '';
        try { path = new URL(url, 'https://morrakiu.github.io').pathname; }
        catch (e) { return false; }
        if (/\/lib\/[^/]+\.js$/.test(path)) return true;
        return /\/(index\.html|app\.js|app\.css|version\.json|sw\.js)$/.test(path);
    }
    function decide(running, remote, opts) {
        opts = opts || {};
        if (!remote || remote === running) return 'none';
        if (opts.busy || opts.reloaded) return 'banner';
        return 'reload';
    }
    return { isFreshShell: isFreshShell, decide: decide };
});
