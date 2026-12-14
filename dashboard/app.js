(function () {
    const J = window.TCMJournal;
    const Life = window.TCMLife;
    const Torn = window.TCMTorn.create({ minGapMs: 1100 });
    const Sync = window.TCMSync.create({ journal: J, fetch: fetch });
    const VIEWS = ['overview', 'employees', 'funds', 'contracts', 'trains', 'lifetime', 'sync', 'settings'];
    const state = {
        company: null,
        life: {},
        cursor: null,
        flat: {},
        journal: null,
        conflicts: [],
        status: '',
        error: ''
    };

    function vaultGet(k) { try { return localStorage.getItem('tcmDash.' + k) || ''; } catch (e) { return ''; } }
    function vaultSet(k, v) { try { localStorage.setItem('tcmDash.' + k, v); } catch (e) {} }
    function deviceId() {
        let id = vaultGet('deviceId');
        if (!/^[a-z0-9]{8,16}$/.test(id)) {
            id = Math.random().toString(36).slice(2, 14).replace(/[^a-z0-9]/g, '');
            while (id.length < 8) id += '0';
            vaultSet('deviceId', id);
        }
        return id;
    }
    function loadLocal() {
        try { state.life = JSON.parse(vaultGet('life') || '{}') || {}; } catch (e) { state.life = {}; }
        try { state.journal = JSON.parse(vaultGet('journal') || 'null'); } catch (e) { state.journal = null; }
        try { state.flat = JSON.parse(vaultGet('flat') || '{}') || {}; } catch (e) { state.flat = {}; }
        try { state.company = JSON.parse(vaultGet('company') || 'null'); } catch (e) { state.company = null; }
        try { state.cursor = JSON.parse(vaultGet('cursor') || 'null'); } catch (e) { state.cursor = null; }
        if (!state.journal) state.journal = J.emptyJournal(deviceId());
    }
    function saveLife() { vaultSet('life', JSON.stringify(state.life)); }
    function saveJournal() { vaultSet('journal', JSON.stringify(state.journal)); vaultSet('flat', JSON.stringify(state.flat)); }
    function employees() {
        const raw = (state.company && (state.company.company_employees || state.company.employees)) || {};
        return Object.keys(raw).map(id => Object.assign({ id: String(id) }, raw[id]));
    }
    function profile() { return (state.company && (state.company.company || state.company.profile)) || {}; }
    function detailed() { return (state.company && (state.company.company_detailed || state.company.detailed)) || {}; }
    function stock() { return (state.company && (state.company.company_stock || state.company.stock)) || {}; }

    function el(html) { const d = document.createElement('div'); d.innerHTML = html; return d; }
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

    function nav() {
        const cur = location.hash.replace('#', '') || 'overview';
        document.getElementById('nav').innerHTML = VIEWS.map(v =>
            '<a href="#' + v + '"' + (v === cur ? ' class="on"' : '') + '>' + v + '</a>'
        ).join('');
        document.getElementById('sync-pill').textContent = state.status || (vaultGet('gistId') ? 'Gist ready' : 'No gist');
    }

    function overview() {
        const p = profile();
        const d = detailed();
        const emps = employees();
        return '<div class="grid">' +
            card('Company', p.name || 'Not loaded') +
            card('Rating', p.rating != null ? p.rating : '—') +
            card('Trains left', d.trains_available != null ? d.trains_available : '—') +
            card('Employees', emps.length || '—') +
            card('Lifetime trains', Object.keys(state.life).length) +
            '</div><p class="notice">Company actions stay in the userscript. <a class="link" href="https://www.torn.com/companies.php" target="_blank" rel="noopener">Open the Torn company page</a>.</p>';
    }
    function card(k, v) { return '<div class="card"><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + '</div></div>'; }

    function employeesView() {
        const rows = employees().map(e => '<tr><td>' + esc(e.name || e.id) + '</td><td>' + esc(e.position || '') + '</td><td>' +
            esc(e.manual_labor || 0) + '</td><td>' + esc(e.intelligence || 0) + '</td><td>' + esc(e.endurance || 0) + '</td><td>' +
            esc((e.effectiveness && (e.effectiveness.total || e.effectiveness.working_stats)) || '') + '</td></tr>').join('');
        return '<table><thead><tr><th>Name</th><th>Position</th><th>MAN</th><th>INT</th><th>END</th><th>Effectiveness</th></tr></thead><tbody>' +
            (rows || '<tr><td colspan="6">Load company data from Settings.</td></tr>') + '</tbody></table>';
    }
    function fundsView() {
        const d = detailed();
        const s = stock();
        const names = Object.keys(s);
        const rows = names.slice(0, 40).map(n => '<tr><td>' + esc(n) + '</td><td>' + esc(s[n].in_stock || 0) + '</td><td>' + esc(s[n].price || 0) + '</td></tr>').join('');
        return '<div class="grid">' + card('Company funds', d.company_funds != null ? d.company_funds : '—') +
            card('Value', d.value != null ? d.value : '—') + '</div>' +
            (rows ? '<table><thead><tr><th>Stock</th><th>In stock</th><th>Price</th></tr></thead><tbody>' + rows + '</tbody></table>' : '<p class="notice">Stock appears when the key can read company stock.</p>');
    }
    function contractsView() {
        const sales = contractsFromFlat();
        const party = (c) => {
            const bad = (v) => v == null || String(v).trim() === '' || String(v) === 'undefined' || String(v) === 'null';
            if (!bad(c.buyerName)) return c.buyerName;
            if (!bad(c.buyerEmpId)) return String(c.buyerEmpId);
            return c.id ? ('Contract ' + c.id) : 'Unknown employee';
        };
        const rows = sales.map(c => '<tr><td>' + esc(party(c)) + '</td><td>' + esc(c.preferredStat || '—') + '</td><td>' +
            esc(c.dailyReservation || 0) + '</td><td><button data-sale="' + esc(c.id) + '" data-stat="man">MAN</button> <button data-sale="' + esc(c.id) + '" data-stat="int">INT</button> <button data-sale="' + esc(c.id) + '" data-stat="end">END</button> <button data-sale="' + esc(c.id) + '" data-stat="">Clear</button></td></tr>').join('');
        return '<p class="notice">Preferred stat is written into the same gist journal the script reads. It does not move anyone.</p><table><thead><tr><th>Employee</th><th>Stat</th><th>Daily</th><th></th></tr></thead><tbody>' +
            (rows || '<tr><td colspan="4">No contracts in the synced journal yet.</td></tr>') + '</tbody></table>';
    }
    function contractsFromFlat() {
        const map = {};
        Object.keys(state.flat || {}).forEach(path => {
            if (path.indexOf('sale/') !== 0) return;
            const bits = path.slice(5).split('/');
            const id = J.dec(bits[0]);
            if (!map[id]) map[id] = { id: id };
            if (bits[1] === 'f' && bits[2]) map[id][J.dec(bits[2])] = state.flat[path];
        });
        return Object.keys(map).map(k => map[k]);
    }
    function trainsView() {
        const agg = Life.aggregate(state.life, {});
        const rows = agg.players.slice(0, 50).map(p => '<tr><td>' + esc(p.name || p.empId) + '</td><td>' + p.trains + '</td></tr>').join('');
        return '<p class="notice">Recent trains the script already stored are merged from gist life files. The lifetime view pulls the full Torn log.</p><table><thead><tr><th>Player</th><th>Trains on file</th></tr></thead><tbody>' +
            (rows || '<tr><td colspan="2">No trains stored yet.</td></tr>') + '</tbody></table>';
    }
    function lifetimeView() {
        const emp = (document.getElementById('f-emp') && document.getElementById('f-emp').value) || '';
        const stat = (document.getElementById('f-stat') && document.getElementById('f-stat').value) || '';
        const from = (document.getElementById('f-from') && document.getElementById('f-from').value) || '';
        const to = (document.getElementById('f-to') && document.getElementById('f-to').value) || '';
        const current = {};
        employees().forEach(e => { current[String(e.id)] = true; });
        const agg = Life.aggregate(state.life, { empId: emp, stat: stat, from: from, to: to, currentIds: current });
        const opts = agg.players.map(p => '<option value="' + esc(p.empId) + '">' + esc(p.name || p.empId) + '</option>').join('');
        const rows = agg.players.map(p => '<tr><td>' + esc(p.name || p.empId) + (p.former ? ' <span class="former">former</span>' : '') + '</td><td>' + p.trains + '</td><td>' + p.man + '</td><td>' + p.int + '</td><td>' + p.end + '</td></tr>').join('');
        return '<div class="row"><button class="primary" id="pull-life">Pull lifetime log</button>' +
            '<label>From <input id="f-from" type="date" value="' + esc(from) + '"></label>' +
            '<label>To <input id="f-to" type="date" value="' + esc(to) + '"></label>' +
            '<select id="f-emp"><option value="">All players</option>' + opts + '</select>' +
            '<select id="f-stat"><option value="">All stats</option><option value="man">MAN</option><option value="int">INT</option><option value="end">END</option></select>' +
            '<button id="apply-filter">Filter</button></div>' +
            '<p class="notice">Needs a key that can read <strong>user logs</strong> (custom key with user → log, or Full Access). Torn code 5 waits and retries. Former employees stay in the history.</p>' +
            '<div class="card"><div class="k">Trains in view</div><div class="v">' + agg.total + '</div><canvas id="chart" width="800" height="180"></canvas></div>' +
            '<table><thead><tr><th>Player</th><th>Trains</th><th>MAN</th><th>INT</th><th>END</th></tr></thead><tbody>' +
            (rows || '<tr><td colspan="5">Nothing in this filter.</td></tr>') + '</tbody></table>';
    }
    function drawChart(months) {
        const c = document.getElementById('chart');
        if (!c) return;
        const ctx = c.getContext('2d');
        ctx.clearRect(0, 0, c.width, c.height);
        const max = months.reduce((m, r) => Math.max(m, r.trains), 1);
        const w = c.width / Math.max(1, months.length);
        ctx.fillStyle = '#7eb8ff';
        months.forEach((r, i) => {
            const h = (r.trains / max) * (c.height - 20);
            ctx.fillRect(i * w + 2, c.height - h, Math.max(1, w - 4), h);
        });
    }
    function syncView() {
        const rows = (state.conflicts || []).map(c => '<tr><td>' + esc(c.path) + '</td><td>' + esc(c.keptDevice) + '</td><td>' + esc(c.kept == null ? 'deleted' : JSON.stringify(c.kept)).slice(0, 80) + '</td></tr>').join('');
        return '<div class="row"><button class="primary" id="sync-now">Sync gist</button><button id="list-revs">List gist history</button></div>' +
            '<p class="notice">This browser is its own device. Sync publishes only this device\'s journal and lifetime files. It does not delete another device\'s trains. A saved key and token stay in this browser. GitHub also keeps older gist revisions at <code>https://gist.github.com/</code> plus your gist id, then Revisions.</p>' +
            '<div id="rev-list"></div>' +
            '<table><thead><tr><th>Conflict path</th><th>Kept device</th><th>Kept value</th></tr></thead><tbody>' +
            (rows || '<tr><td colspan="3">No open conflicts.</td></tr>') + '</tbody></table>';
    }
    function settingsView() {
        return '<p class="notice">The Torn key and GitHub token are stored in this browser only. They are not written to the gist and are not sent anywhere except api.torn.com and api.github.com.</p>' +
            '<div class="row"><label>Torn API key <input id="api-key" type="password" autocomplete="off" value="' + esc(vaultGet('apiKey')) + '"></label></div>' +
            '<div class="row"><label>GitHub token <input id="gh-token" type="password" autocomplete="off" value="' + esc(vaultGet('ghToken')) + '"></label></div>' +
            '<div class="row"><label>Gist id <input id="gist-id" type="text" value="' + esc(vaultGet('gistId')) + '"></label></div>' +
            '<div class="row"><button class="primary" id="save-secrets">Save locally</button><button id="load-company">Load company</button></div>' +
            '<p class="notice">User log access is required for lifetime history. A company-only key can still load the overview. <span class="err" id="set-err"></span></p>' +
            '<h3>Not in this dashboard</h3><ul class="notice">' +
            '<li>Quick Train, Train Next, Stat Rotation, and contract step clicks. Those change Torn and stay in the userscript, one press per request.</li>' +
            '<li>Google Sheets and Discord posting. The saved config can sync, but this page does not call those services.</li>' +
            '<li>Benchmark crawls and price experiments. They are local to the script and are not in the gist journal.</li>' +
            '<li>Withdrawal presets and page highlights. They are Torn page controls, not API data.</li>' +
            '</ul>';
    }

    const renderers = {
        overview: overview, employees: employeesView, funds: fundsView, contracts: contractsView,
        trains: trainsView, lifetime: lifetimeView, sync: syncView, settings: settingsView
    };

    function render() {
        const name = location.hash.replace('#', '') || 'overview';
        const fn = renderers[name] || overview;
        document.getElementById('main').innerHTML = (state.error ? '<p class="notice err">' + esc(state.error) + '</p>' : '') + fn();
        nav();
        if (name === 'lifetime') drawChart(Life.aggregate(state.life, {}).months);
        wire();
    }
    function wire() {
        const save = document.getElementById('save-secrets');
        if (save) save.onclick = () => {
            vaultSet('apiKey', document.getElementById('api-key').value.trim());
            vaultSet('ghToken', document.getElementById('gh-token').value.trim());
            vaultSet('gistId', document.getElementById('gist-id').value.trim());
            state.error = '';
            state.status = 'Saved in this browser';
            render();
        };
        const load = document.getElementById('load-company');
        if (load) load.onclick = () => loadCompany().catch(showFail);
        const pull = document.getElementById('pull-life');
        if (pull) pull.onclick = () => pullLifetime().catch(showFail);
        const filter = document.getElementById('apply-filter');
        if (filter) filter.onclick = render;
        const sync = document.getElementById('sync-now');
        if (sync) sync.onclick = () => syncGist().catch(showFail);
        const revs = document.getElementById('list-revs');
        if (revs) revs.onclick = () => listHistory().catch(showFail);
        document.querySelectorAll('[data-sale]').forEach(btn => {
            btn.onclick = () => setPreferred(btn.getAttribute('data-sale'), btn.getAttribute('data-stat'));
        });
    }
    function showFail(err) {
        const info = Torn.classify(err);
        state.error = info.message;
        state.status = info.kind;
        render();
    }
    async function loadCompany() {
        const key = vaultGet('apiKey');
        if (!key) { state.error = 'Add a Torn API key first. It stays in this browser.'; render(); return; }
        state.error = '';
        state.status = 'Loading company…';
        render();
        const attempts = ['profile,employees,detailed,stock,news', 'profile,employees', 'profile'];
        let last = null;
        for (let i = 0; i < attempts.length; i++) {
            try {
                const data = await Torn.call('https://api.torn.com/company/?selections=' + attempts[i] + '&key=' + encodeURIComponent(key));
                state.company = data;
                vaultSet('company', JSON.stringify(data));
                state.status = 'Company loaded';
                state.error = '';
                location.hash = '#overview';
                render();
                return;
            } catch (e) {
                last = e;
                if (Number(e.code) === 16 || Number(e.code) === 15) continue;
                throw e;
            }
        }
        throw last || { code: 16, message: 'Access level too low' };
    }
    async function pullLifetime() {
        const key = vaultGet('apiKey');
        if (!key) throw { code: 1, message: 'No API key.' };
        state.status = 'Reading user log 6263…';
        render();
        const now = Math.floor(Date.now() / 1000);
        const fromTs = state.cursor && state.cursor.complete ? Math.max(0, (state.cursor.newest || now) - 86400) : 0;
        let toTs = now;
        let nano = '';
        let pages = 0;
        let guard = 0;
        while (guard++ < 500) {
            const url = Life.query(key, fromTs, toTs, nano);
            const data = await Torn.call(url);
            const entries = Life.listEntries(data);
            Life.ingest(state.life, entries);
            pages++;
            let oldest = null;
            let oldestCount = 0;
            entries.forEach(e => {
                const ts = Number(e.timestamp);
                if (!ts) return;
                if (oldest == null || ts < oldest) { oldest = ts; oldestCount = 1; }
                else if (ts === oldest) oldestCount++;
            });
            if (oldest != null && oldest <= fromTs) break;
            if (entries.length < 100) break;
            const next = Life.nextPage(data, {
                toTs: nano ? null : toTs, nanostamp: nano, fromTs: fromTs,
                entryCount: entries.length, oldest: oldest, oldestCount: oldestCount, pageSize: 100
            });
            if (!next) break;
            toTs = next.toTs == null ? toTs : next.toTs;
            nano = next.nanostamp || '';
            state.status = 'Log page ' + pages;
        }
        state.cursor = { complete: true, newest: now, pages: pages };
        vaultSet('cursor', JSON.stringify(state.cursor));
        saveLife();
        state.status = 'Lifetime log updated (' + pages + ' pages)';
        state.error = '';
        await pushLife().catch(() => {});
        render();
    }
    function setPreferred(id, stat) {
        const path = 'sale/' + J.enc(id) + '/f/' + J.enc('preferredStat');
        const next = Object.assign({}, state.flat);
        if (!stat) delete next[path];
        else next[path] = stat;
        const ops = J.diff(state.flat, next);
        if (!ops.length) return;
        state.journal = J.append(state.journal, ops);
        state.flat = next;
        saveJournal();
        state.status = 'Preferred stat saved locally. Sync to publish.';
        render();
    }
    async function syncGist() {
        const token = vaultGet('ghToken');
        const gistId = vaultGet('gistId');
        if (!token || !gistId) { state.error = 'Add a GitHub token and gist id. They stay in this browser.'; render(); return; }
        state.status = 'Reading gist…';
        const remote = await Sync.readGist(token, gistId);
        const merged = Sync.integrate(state.journal, remote.files);
        const edits = window.TCMRepair.localEdits(J, merged.flat, state.flat);
        let journal = merged.journal;
        if (edits.length) journal = J.append(journal, edits);
        state.journal = journal;
        const remoteParsed = Sync.parseFiles(remote.files);
        const others = remoteParsed.journals.filter(j => j.deviceId !== journal.deviceId);
        const folded = J.fold(merged.bases, [journal].concat(others));
        state.flat = folded.flat;
        state.conflicts = folded.conflicts;
        const restores = window.TCMRepair.suspiciousLogRestores(J, remoteParsed.journals.concat([journal]), merged.bases);
        if (restores.length) {
            const keep = {};
            Object.keys(remote.files).forEach(name => {
                if (name.indexOf('tcm-j-') === 0 || name.indexOf('tcm-b-') === 0) keep[name] = remote.files[name];
            });
            await Sync.backupFiles(token, gistId, keep, 'Before restoring fields deleted by a device that never wrote them');
            journal = J.append(journal, restores);
            state.journal = journal;
            const again = J.fold(merged.bases, [journal].concat(others));
            state.flat = again.flat;
            state.conflicts = again.conflicts;
        }
        state.life = Life.mergeFiles(remote.files);
        const localLife = Life.mergeFiles(lifeFileMap());
        Life.ingest(state.life, Object.keys(localLife).map(id => localLife[id]));
        saveJournal();
        saveLife();
        await Sync.pushJournal(token, gistId, state.journal);
        await pushLife();
        state.status = 'Synced';
        state.error = '';
        render();
    }
    function countsFromFiles(files) {
        const parsed = Sync.parseFiles(files);
        const folded = J.fold(parsed.bases, parsed.journals);
        return window.TCMRepair.trainCounts(folded.flat);
    }
    async function listHistory() {
        const token = vaultGet('ghToken');
        const gistId = vaultGet('gistId');
        if (!token || !gistId) { state.error = 'Add a GitHub token and gist id first.'; render(); return; }
        const commits = await Sync.listRevisions(token, gistId);
        const box = document.getElementById('rev-list');
        if (!box) return;
        box.innerHTML = '<p class="notice">Each row is a gist revision. Preview counts, then restore only if you choose to. Restore writes a tcm-backup file first and does not delete files.</p>' +
            commits.slice(0, 20).map(c => '<div class="row"><span>' + esc(c.committed_at || c.version) + '</span><button data-rev="' + esc(c.version) + '">Preview counts</button><button data-restore="' + esc(c.version) + '">Restore this revision</button><span data-counts="' + esc(c.version) + '"></span></div>').join('');
        box.querySelectorAll('[data-rev]').forEach(btn => {
            btn.onclick = async () => {
                const rev = await Sync.readRevision(token, gistId, btn.getAttribute('data-rev'));
                const counts = countsFromFiles(rev.files);
                const slot = box.querySelector('[data-counts="' + btn.getAttribute('data-rev') + '"]');
                if (slot) slot.textContent = counts.map(r => r.name + ': ' + r.trains).join(', ') || 'no train rows';
            };
        });
        box.querySelectorAll('[data-restore]').forEach(btn => {
            btn.onclick = () => restoreRevision(btn.getAttribute('data-restore')).catch(showFail);
        });
    }
    async function restoreRevision(sha) {
        const token = vaultGet('ghToken');
        const gistId = vaultGet('gistId');
        const current = await Sync.readGist(token, gistId);
        const keep = {};
        Object.keys(current.files).forEach(name => {
            if (name.indexOf('tcm-j-') === 0 || name.indexOf('tcm-b-') === 0) keep[name] = current.files[name];
        });
        await Sync.backupFiles(token, gistId, keep, 'Before restoring gist revision ' + sha);
        const rev = await Sync.readRevision(token, gistId, sha);
        const files = {};
        Object.keys(rev.files).forEach(name => {
            if (name.indexOf('tcm-j-') === 0 || name.indexOf('tcm-b-') === 0) files[name] = rev.files[name];
        });
        if (!Object.keys(files).length) throw new Error('That revision has no journal files.');
        await Sync.patchNamed(token, gistId, files);
        state.status = 'Restored journals from ' + sha + '. Backup file was written first.';
        state.error = '';
        render();
    }
    function lifeFileMap() {
        const parts = Life.shard(deviceId(), state.life);
        const files = {};
        parts.forEach(p => { files[p.name] = JSON.stringify(p.body); });
        return files;
    }
    async function pushLife() {
        const token = vaultGet('ghToken');
        const gistId = vaultGet('gistId');
        if (!token || !gistId) return;
        await Sync.pushLife(token, gistId, Life.shard(deviceId(), state.life));
    }

    loadLocal();
    window.addEventListener('hashchange', render);
    render();
})();
