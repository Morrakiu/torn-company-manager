(function () {
    const TCM_DASH_VERSION = '11.2.14';
    const J = window.TCMJournal;
    const Life = window.TCMLife;
    const Speed = window.TCMSpeed;
    const Usage = window.TCMUsage;
    const Torn = window.TCMTorn.create({
        minGapMs: 1000,
        budgetPerMin: 60,
        onCall: function () {},
        onLimited: function () {
            const r = Speed.rates(rateSetting());
            state.speed = Speed.noteRateLimit(speedBook(), Date.now(), r.catchUpGapMs);
            Torn.setPace(r.verifyGapMs, r.verifyPerMin);
        }
    });
    const Sync = window.TCMSync.create({ journal: J, fetch: fetch });
    const Coverage = window.TCMCoverage;
    const Cache = window.TCMCache.create();
    const VIEWS = ['overview', 'employees', 'funds', 'contracts', 'trains', 'lifetime', 'sync', 'settings'];
    const state = {
        company: null,
        life: {},
        names: {},
        coverage: null,
        speed: null,
        snapshots: [],
        gistFiles: null,
        cursor: null,
        flat: {},
        journal: null,
        conflicts: [],
        contractId: '',
        status: '',
        error: '',
        cacheInfo: null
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
        try { state.names = JSON.parse(vaultGet('names') || '{}') || {}; } catch (e) { state.names = {}; }
        try { state.coverage = JSON.parse(vaultGet('coverage') || 'null'); } catch (e) { state.coverage = null; }
        try { state.journal = JSON.parse(vaultGet('journal') || 'null'); } catch (e) { state.journal = null; }
        try { state.flat = JSON.parse(vaultGet('flat') || '{}') || {}; } catch (e) { state.flat = {}; }
        try { state.company = JSON.parse(vaultGet('company') || 'null'); } catch (e) { state.company = null; }
        try { state.cursor = JSON.parse(vaultGet('cursor') || 'null'); } catch (e) { state.cursor = null; }
        if (!state.journal) state.journal = J.emptyJournal(deviceId());
    }
    function saveLife() {
        vaultSet('life', JSON.stringify(state.life));
        vaultSet('names', JSON.stringify(state.names || {}));
        vaultSet('coverage', JSON.stringify(state.coverage || null));
        persistCache();
    }
    function saveJournal() {
        vaultSet('journal', JSON.stringify(state.journal));
        vaultSet('flat', JSON.stringify(state.flat));
        persistCache();
    }
    function bundle() {
        return {
            life: state.life, names: state.names, logs: [], snapshots: state.snapshots || [],
            flat: state.flat, journal: state.journal, conflicts: state.conflicts, company: state.company,
            coverage: state.coverage, speed: state.speed, files: (state.gistFiles && state.gistFiles.files) || {},
            fileMeta: (state.gistFiles && state.gistFiles.fileMeta) || {},
            revision: (state.gistFiles && state.gistFiles.revision) || '', lastSync: state.status || ''
        };
    }
    function persistCache() {
        state.writes = (state.writes || 0) + 1;
        return Cache.save(bundle()).then(bytes => {
            state.cacheInfo = Cache.statusFrom(Object.assign(bundle(), { bytes: bytes }));
        }).catch(() => {}).finally(() => {
            state.writes = Math.max(0, (state.writes || 1) - 1);
            if (!state.writes && state.updateReady) offerUpdate();
        });
    }
    function applyBundle(b) {
        if (!b) return;
        state.life = b.life || state.life || {};
        state.names = b.names || state.names || {};
        state.snapshots = b.snapshots || [];
        state.flat = b.flat || state.flat || {};
        state.journal = b.journal || state.journal;
        state.conflicts = b.conflicts || [];
        state.company = b.company || state.company;
        state.coverage = b.coverage || state.coverage;
        state.speed = b.speed || state.speed;
        state.gistFiles = { files: b.files || {}, fileMeta: b.fileMeta || {}, revision: b.revision || '', updated: '' };
        state.cacheInfo = Cache.statusFrom(b);
        persistUsage(Usage.mergeScript(Usage.fresh(), b.files || {}, Date.now()));
    }
    function rateSetting() {
        if (!state.flat) return undefined;
        return state.flat['set/' + J.enc('apiRateLimit')];
    }
    function speedBook() {
        if (!state.speed || !state.speed.ranges) state.speed = Speed.fromLegacy(state.speed || state.coverage);
        state.speed = Speed.clampLeadingEmpty(state.speed, Object.keys(state.life || {}).map(id => state.life[id]));
        return state.speed;
    }
    function applyPace() {
        const pace = Speed.paceFor(speedBook(), Date.now(), rateSetting());
        Torn.setPace(pace.gapMs, pace.perMin);
        state.speedPace = pace;
        return pace;
    }
    function employees() {
        const raw = (state.company && (state.company.company_employees || state.company.employees)) || {};
        return Object.keys(raw).map(id => Object.assign({ id: String(id) }, raw[id]));
    }
    function profile() { return (state.company && (state.company.company || state.company.profile)) || {}; }
    function detailed() { return (state.company && (state.company.company_detailed || state.company.detailed)) || {}; }
    function stock() { return (state.company && (state.company.company_stock || state.company.stock)) || {}; }

    function el(html) { const d = document.createElement('div'); d.innerHTML = html; return d; }
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

    function paintPill() {
        const el = document.getElementById('sync-pill');
        if (!el) return;
        const s = state.syncState;
        if (!s) { el.textContent = 'Not synced'; return; }
        if (s.kind === 'syncing') el.textContent = 'Syncing';
        else if (s.kind === 'offline') el.textContent = 'Offline';
        else if (s.kind === 'error') el.textContent = 'Sync error';
        else if (s.kind === 'paused') el.textContent = 'Paused';
        else if (s.kind === 'off') el.textContent = 'Auto-sync off';
        else if (s.kind === 'backoff') el.textContent = 'Waiting';
        else el.textContent = 'Synced ' + new Date(s.at || Date.now()).toLocaleTimeString();
    }
    function loadUsage() {
        try { return Usage.trim(JSON.parse(localStorage.getItem('tcmDash.apiUsage') || 'null') || Usage.fresh()); }
        catch (e) { return Usage.fresh(); }
    }
    function persistUsage(bag) {
        const next = Usage.trim(bag);
        state.usage = next;
        try { localStorage.setItem('tcmDash.apiUsage', JSON.stringify(next)); } catch (e) {}
        if (usageChannel) { try { usageChannel.postMessage({ type: 'usage', bag: next }); } catch (e) {} }
        paintMeter();
    }
    function meterCopy(view, rates) {
        const tasks = (view.tasks || []).map(row => row.task + (view.devices > 1 ? (' (' + row.deviceId + ')') : '')).join('; ');
        return 'Script calls in the last 60 seconds: ' + view.minute + ' of Torn\'s 100 calls/minute. ' +
            'This bar ignores dashboard Torn calls. Script setting ' + rates.maxPerMin + '/min. ' +
            'Today ' + view.scriptToday + ' from ' + (view.devices || 0) + ' script device' + ((view.devices === 1) ? '' : 's') + '. ' +
            (tasks ? ('Current script task: ' + tasks + '. ') : 'No script task is running. ') +
            (view.scriptAt ? ('Last script usage publish ' + view.scriptAt + '. ') : 'Script usage appears after the script publishes its usage file. ') +
            'Counts from every script device on this gist are added together, because Torn\'s 100/minute cap is shared. Other tools are not included.';
    }
    function paintMeter() {
        const box = document.getElementById('api-meter');
        const fill = document.getElementById('api-meter-fill');
        const label = document.getElementById('api-meter-btn');
        if (!box || !fill || !label) return;
        const bag = state.usage || loadUsage();
        const view = Usage.summarize(bag, Date.now());
        const rates = Speed.rates(rateSetting());
        fill.style.width = Math.min(100, view.minute) + '%';
        box.classList.remove('warn', 'bad');
        if (view.color !== 'ok') box.classList.add(view.color);
        label.textContent = view.minute + '/100' + (view.task ? (' · ' + view.task) : '');
        const scriptMark = document.getElementById('api-meter-script');
        if (scriptMark) scriptMark.style.left = Math.min(100, rates.maxPerMin) + '%';
        const text = meterCopy(view, rates);
        box.title = text;
        label.title = text;
        const pop = document.getElementById('api-meter-pop');
        if (pop && !pop.hidden) pop.textContent = text;
    }
    function nav() {
        const cur = location.hash.replace('#', '') || 'overview';
        document.getElementById('nav').innerHTML = VIEWS.map(v =>
            '<a href="#' + v + '"' + (v === cur ? ' class="on"' : '') + '>' + v + '</a>'
        ).join('');
        paintPill();
        paintMeter();
        const ver = document.getElementById('dash-version');
        if (ver) ver.textContent = 'v' + TCM_DASH_VERSION;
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
        const C = window.TCMContracts;
        const today = C.todayIso();
        const all = C.parse(state.flat, J);
        const q = ((document.getElementById('c-q') && document.getElementById('c-q').value) || '').toLowerCase();
        const filt = (document.getElementById('c-status') && document.getElementById('c-status').value) || '';
        const sort = (document.getElementById('c-sort') && document.getElementById('c-sort').value) || 'start';
        const roster = {};
        employees().forEach(e => { roster[String(e.id)] = e; if (e.name) Life.rememberName(state.names, String(e.id), e.name, ''); });
        function contractSources() { return { flat: state.flat, J: J }; }
        function shown(c) {
            const done = C.trainsUsed(c, state.life, contractSources());
            const name = Life.displayName({ empId: String(c.buyerEmpId || ''), nameAt: c.buyerName || '' }, state.names) || C.party(c);
            const pos = roster[String(c.buyerEmpId)] && roster[String(c.buyerEmpId)].position || '';
            return { c: c, done: done, name: name, pos: pos, st: C.statusOf(c, done, today), left: C.daysRemaining(c, done, today) };
        }
        let rows = all.map(shown).filter(r => r.st !== 'deleted' || filt === 'deleted');
        if (q) rows = rows.filter(r => (r.name + ' ' + r.pos + ' ' + (r.c.notes || '')).toLowerCase().indexOf(q) >= 0);
        if (filt === 'completed') rows = rows.filter(r => r.st === 'completed');
        else if (filt) rows = rows.filter(r => r.st === filt);
        rows.sort((a, b) => {
            if (sort === 'name') return String(a.name).localeCompare(String(b.name));
            if (sort === 'left') return (a.left == null ? 9999 : a.left) - (b.left == null ? 9999 : b.left);
            if (sort === 'pay') return C.contractedValue(b.c) - C.contractedValue(a.c);
            return String(b.c.startDate || '').localeCompare(String(a.c.startDate || ''));
        });
        const sum = C.summary(all, state.life, today, contractSources());
        const selected = state.contractId === 'new' ? C.blank('new') : all.find(c => c.id === state.contractId);
        const detail = selected ? contractDetail(selected, shown(selected), roster) : '';
        const body = rows.map(r => '<tr data-open="' + esc(r.c.id) + '"><td>' + esc(r.name) + '</td><td>' + esc(r.pos || '—') + '</td><td><span class="badge ' + esc(r.st) + '">' + esc(r.st) + '</span></td><td>' + esc(r.c.startDate || '—') + '</td><td>' + (r.left == null ? '—' : r.left) + '</td><td>' + r.done + (C.openEnded(r.c) ? '' : ('/' + (r.c.totalTrains || 0))) + '</td><td>' + esc(money(C.contractedValue(r.c))) + '</td></tr>').join('');
        return '<div class="grid">' + card('Active', sum.active) + card('Expiring in 7 days', sum.expiring) + card('Contracted pay', money(sum.value)) + '</div>' +
            '<p class="notice">These are training contracts from the userscript. A train the script logs shows up here on the next gist check, about every 15 seconds, without another Torn log pull. Saving here writes the same gist fields the script reads. It does not train anyone or change a Torn position.</p>' +
            '<div class="row"><input id="c-q" placeholder="Search name, position, notes" value="' + esc(q) + '">' +
            '<select id="c-status"><option value="">All statuses</option><option value="active"' + (filt === 'active' ? ' selected' : '') + '>Active</option><option value="upcoming"' + (filt === 'upcoming' ? ' selected' : '') + '>Upcoming</option><option value="expiring"' + (filt === 'expiring' ? ' selected' : '') + '>Expiring soon</option><option value="completed"' + (filt === 'completed' ? ' selected' : '') + '>Completed</option><option value="deleted"' + (filt === 'deleted' ? ' selected' : '') + '>Deleted</option></select>' +
            '<select id="c-sort"><option value="start"' + (sort === 'start' ? ' selected' : '') + '>Start date</option><option value="name"' + (sort === 'name' ? ' selected' : '') + '>Name</option><option value="left"' + (sort === 'left' ? ' selected' : '') + '>Days left</option><option value="pay"' + (sort === 'pay' ? ' selected' : '') + '>Pay</option></select>' +
            '<button id="c-apply">Filter</button><button class="primary" id="c-new">New contract</button></div>' +
            '<table><thead><tr><th>Player</th><th>Position</th><th>Status</th><th>Start</th><th>Days left</th><th>Trains</th><th>Contracted pay</th></tr></thead><tbody>' +
            (body || '<tr><td colspan="7">No contracts in this filter.</td></tr>') + '</tbody></table>' + detail;
    }
    function money(n) {
        const v = Math.round(Number(n) || 0);
        return '$' + v.toLocaleString('en-US');
    }
    function contractDetail(c, view, roster) {
        const C = window.TCMContracts;
        const name = view.name;
        const hist = (Array.isArray(c.changeLog) ? c.changeLog : []).slice().reverse().map(h => '<li>' + esc(h.at || '') + ' · ' + esc(h.action || '') + ' — ' + esc(h.summary || '') + '</li>').join('');
        const pays = (c.payments || []).map(p => '<li>' + esc(p.date || '') + ' · ' + esc(money(p.amount)) + (p.note ? (' · ' + esc(p.note)) : '') + '</li>').join('');
        const opts = employees().map(e => '<option value="' + esc(e.id) + '"' + (String(e.id) === String(c.buyerEmpId) ? ' selected' : '') + '>' + esc(e.name || e.id) + '</option>').join('');
        return '<div class="card"><div class="k">' + esc(name) + (view.pos ? (' · ' + esc(view.pos)) : '') + '</div>' +
            '<p class="notice">' + esc(C.openEnded(c) ? 'Open-ended' : ((c.totalTrains || 0) + ' trains')) + ' · ' + esc(money(c.pricePerTrain || 0)) + '/train · daily ' + esc(c.dailyReservation || 0) +
            ' · start ' + esc(c.startDate || '—') + (c.endDate ? (' · end ' + esc(c.endDate)) : '') +
            ' · ' + (view.left == null ? 'no fixed end' : (view.left + ' days left')) +
            ' · trains used ' + view.done + ' · paid ' + esc(money(C.paid(c))) + '</p>' +
            '<p class="notice">' + esc(c.notes || 'No notes.') + '</p>' +
            '<div class="row"><label>Player <select id="c-buyer"><option value="">Select</option>' + opts + '</select></label>' +
            '<label>Name <input id="c-name" value="' + esc(c.buyerName || '') + '"></label>' +
            '<label>Price/train <input id="c-price" value="' + esc(c.pricePerTrain || 0) + '"></label>' +
            '<label>Total trains <input id="c-total" value="' + esc(c.totalTrains || 0) + '"></label>' +
            '<label>Daily <input id="c-daily" value="' + esc(c.dailyReservation || 0) + '"></label>' +
            '<label>Start <input id="c-start" type="date" value="' + esc(c.startDate || '') + '"></label>' +
            '<label>End <input id="c-end" type="date" value="' + esc(c.endDate || '') + '"></label>' +
            '<label>Stat <select id="c-stat"><option value="">None</option><option value="man"' + (c.preferredStat === 'man' ? ' selected' : '') + '>MAN</option><option value="int"' + (c.preferredStat === 'int' ? ' selected' : '') + '>INT</option><option value="end"' + (c.preferredStat === 'end' ? ' selected' : '') + '>END</option></select></label>' +
            '<label><input id="c-open" type="checkbox"' + (C.openEnded(c) ? ' checked' : '') + '> Open-ended</label></div>' +
            '<div class="row"><textarea id="c-notes" rows="2" style="min-width:240px">' + esc(c.notes || '') + '</textarea></div>' +
            '<div class="row"><button class="primary" id="c-save">Save</button><button id="c-renew">Renew / extend</button><button id="c-end">End</button><button id="c-delete">Delete</button>' +
            '<button id="c-life" data-emp="' + esc(c.buyerEmpId || '') + '">Training history</button><button id="c-close">Close</button></div>' +
            '<p class="notice">Payments</p><ul class="notice">' + (pays || '<li>None yet.</li>') + '</ul>' +
            '<p class="notice">Change history</p><ul class="notice">' + (hist || '<li>No dashboard edits yet. The script keeps the latest value of each field.</li>') + '</ul></div>';
    }
    function readContractForm(base) {
        const C = window.TCMContracts;
        const buyer = document.getElementById('c-buyer');
        const emp = buyer ? buyer.value : (base.buyerEmpId || '');
        const roster = employees().find(e => String(e.id) === String(emp));
        const next = Object.assign({}, base);
        next.buyerEmpId = emp;
        next.buyerName = (document.getElementById('c-name') && document.getElementById('c-name').value.trim()) || (roster && roster.name) || base.buyerName || '';
        next.pricePerTrain = Math.max(0, parseInt(document.getElementById('c-price') && document.getElementById('c-price').value, 10) || 0);
        next.totalTrains = Math.max(0, parseInt(document.getElementById('c-total') && document.getElementById('c-total').value, 10) || 0);
        next.dailyReservation = Math.max(0, parseInt(document.getElementById('c-daily') && document.getElementById('c-daily').value, 10) || 0);
        next.startDate = (document.getElementById('c-start') && document.getElementById('c-start').value) || base.startDate || C.todayIso();
        next.endDate = (document.getElementById('c-end') && document.getElementById('c-end').value) || '';
        next.preferredStat = (document.getElementById('c-stat') && document.getElementById('c-stat').value) || '';
        next.openEnded = !!(document.getElementById('c-open') && document.getElementById('c-open').checked);
        if (next.openEnded) next.totalTrains = 0;
        next.notes = (document.getElementById('c-notes') && document.getElementById('c-notes').value) || '';
        if (!next.preferredStat) delete next.preferredStat;
        if (!next.endDate) delete next.endDate;
        return next;
    }
    function saveOpenContract(action, summary, renew, end, del) {
        const C = window.TCMContracts;
        const all = C.parse(state.flat, J);
        const base = state.contractId === 'new' ? C.blank(String(Date.now())) : all.find(c => c.id === state.contractId);
        if (!base) return;
        let next = readContractForm(base);
        if (!next.buyerEmpId && !next.buyerName) { state.error = 'Choose a player or enter a name.'; render(); return; }
        if (renew) {
            next.active = true;
            next.deleted = false;
            if (!C.openEnded(next)) next.totalTrains = (Number(next.totalTrains) || 0) + Math.max(1, Number(next.dailyReservation) || 1) * 7;
        }
        if (end) next.active = false;
        if (del) { next.active = false; next.deleted = true; }
        writeContract(next, action, summary);
    }
    function writeContract(rec, action, summary) {
        const C = window.TCMContracts;
        const stamped = C.withLog(rec, action, summary);
        const result = C.commit(state.flat, stamped, J);
        state.journal = J.append(state.journal, result.ops);
        state.flat = result.flat;
        state.contractId = stamped.id;
        saveJournal();
        if (typeof Auto !== 'undefined' && Auto.schedulePush) Auto.schedulePush();
        state.status = 'Contract saved locally. Sync will publish it.';
        state.error = '';
        render();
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
        const emp = state.lifeFocus || (document.getElementById('f-emp') && document.getElementById('f-emp').value) || '';
        const stat = (document.getElementById('f-stat') && document.getElementById('f-stat').value) || '';
        const from = (document.getElementById('f-from') && document.getElementById('f-from').value) || '';
        const to = (document.getElementById('f-to') && document.getElementById('f-to').value) || '';
        const director = (document.getElementById('f-dir') && document.getElementById('f-dir').value) || '';
        const current = {};
        employees().forEach(e => { current[String(e.id)] = true; if (e.name) Life.rememberName(state.names, String(e.id), e.name, ''); });
        const agg = Life.aggregate(state.life, { empId: emp, stat: stat, from: from, to: to, directorId: director, currentIds: current, names: state.names });
        const dirs = {};
        Object.keys(state.life).forEach(id => { const row = state.life[id]; if (row && row.directorId) dirs[row.directorId] = row.directorName || row.directorId; });
        const dirOpts = Object.keys(dirs).map(id => '<option value="' + esc(id) + '"' + (id === director ? ' selected' : '') + '>' + esc(dirs[id]) + ' [' + esc(id) + ']</option>').join('');
        const opts = agg.players.map(p => '<option value="' + esc(p.empId) + '"' + (p.empId === emp ? ' selected' : '') + '>' + esc(p.name || p.empId) + '</option>').join('');
        const detail = (agg.rows || []).slice().sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 300).map(r => {
            const ts = Number(r.ts) > 100000000000 ? Math.floor(Number(r.ts) / 1000) : Number(r.ts);
            const when = new Date(ts * 1000).toISOString().slice(0, 10);
            const mark = Speed.statusAt(speedBook(), ts);
            return '<tr><td>' + esc(Life.displayName(r, state.names)) + '</td><td>' + esc(r.directorName || 'Unknown') + (r.directorId ? ' [' + esc(r.directorId) + ']' : '') + '</td><td>' + r.man + '/' + r.int + '/' + r.end + '</td><td>' + esc(when) + '</td><td>' + esc(mark) + '</td></tr>';
        }).join('');
        const rows = agg.players.map(p => '<tr><td>' + esc(p.name || p.empId) + (p.former ? ' <span class="former">former</span>' : '') + '</td><td>' + p.trains + '</td><td>' + p.man + '</td><td>' + p.int + '</td><td>' + p.end + '</td></tr>').join('');
        return '<div class="row"><button class="primary" id="pull-life">Pull lifetime log</button><button id="resolve-names">Resolve names</button>' +
            '<label>From <input id="f-from" type="date" value="' + esc(from) + '"></label>' +
            '<label>To <input id="f-to" type="date" value="' + esc(to) + '"></label>' +
            '<select id="f-emp"><option value="">All players</option>' + opts + '</select>' +
            '<select id="f-stat"><option value="">All stats</option><option value="man"' + (stat === 'man' ? ' selected' : '') + '>MAN</option><option value="int"' + (stat === 'int' ? ' selected' : '') + '>INT</option><option value="end"' + (stat === 'end' ? ' selected' : '') + '>END</option></select>' +
            '<select id="f-dir"><option value="">All directors</option>' + dirOpts + '</select>' +
            '<button id="apply-filter">Filter</button></div>' +
            '<p class="notice">Log 6263 is the key owner\'s user log. It names the employee, not the director. The director column is that key owner, unless the log itself includes a director id. A later director is not copied onto older rows. Names come from the log, the roster, then a throttled profile lookup. A missing name stays as the player id. <strong>' + agg.total + '</strong> deduped trains in this filter.</p>' +
            '<div class="card"><canvas id="chart" width="800" height="180"></canvas></div>' +
            '<table><thead><tr><th>Player</th><th>Trains</th><th>MAN</th><th>INT</th><th>END</th></tr></thead><tbody>' +
            (rows || '<tr><td colspan="5">Nothing in this filter.</td></tr>') + '</tbody></table>' +
            '<table><thead><tr><th>Player</th><th>Director at the time</th><th>MAN/INT/END</th><th>Date</th><th>Log range</th></tr></thead><tbody>' +
            (detail || '<tr><td colspan="4">Nothing in this filter.</td></tr>') + '</tbody></table>';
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
        const info = state.cacheInfo || Cache.statusFrom(bundle());
        const labelRanges = (speedBook().ranges || []).map(r => r.from + '–' + r.to).join(', ') || 'none yet';
        const openText = info.open ? (' resume ' + info.open.from + '–' + info.open.to) : '';
        const pace = state.speedPace || Speed.paceFor(speedBook(), Date.now(), rateSetting());
        const rates = Speed.rates(rateSetting());
        const phaseName = pace.throttled ? 'Catching up (slowed)' : (pace.phase === 'catchup' ? 'Catching up' : (pace.phase === 'verify' ? 'Verifying' : 'Idle'));
        const nowSec = Math.floor(Date.now() / 1000);
        const segs = Speed.timeline(speedBook(), nowSec);
        const span = segs.reduce((m, s) => m + (s.to - s.from), 0) || 1;
        const bar = segs.map(s => '<i class="' + esc(s.state) + '" style="width:' + ((s.to - s.from) / span * 100) + '%" title="' + esc(s.state) + '"></i>').join('');
        const eta = Speed.etaMinutes(speedBook(), nowSec, pace.perMin);
        return '<div class="row"><button class="primary" id="sync-now">Sync gist</button><button id="list-revs">List gist history</button><button id="reverify">Re-verify</button></div>' +
            '<div class="card"><div class="k">' + esc(phaseName) + '</div><div class="v" style="font-size:16px;">' + esc(Math.round(pace.perMin * 10) / 10) + '/min</div>' +
            '<p class="notice">Catch-up uses the script setting of ' + rates.maxPerMin + ' calls/minute (default 60, never above 100). Verification is 25% of that, ' + (Math.round(rates.verifyPerMin * 10) / 10) + '/min. About ' + eta + ' min left for the remaining ranges.</p>' +
            '<div class="timeline">' + bar + '</div></div>' +
            '<div class="card"><div class="k">Local cache</div><div class="v" style="font-size:16px;">' + esc(info.bytes || 0) + ' bytes</div>' +
            '<p class="notice">Last sync ' + esc(info.lastSync || 'never') + '. Coverage ' + esc(labelRanges + openText) + '. ' +
            esc(info.logs || 0) + ' lifetime rows, ' + esc(info.names || 0) + ' names, ' + esc(info.snapshots || 0) + ' company snapshots. This stays in this browser.</p>' +
            '<div class="row"><button id="cache-export">Export</button><label><input id="cache-secrets" type="checkbox"> Include secrets</label>' +
            '<button id="cache-import">Import</button><input id="cache-file" type="file" accept="application/json">' +
            '<button id="cache-clear">Clear cache</button></div></div>' +
            '<p class="notice">This browser is its own device. Sync publishes only this device\'s journal and lifetime files. An empty cache does not delete gist fields. A saved key and token stay in this browser. GitHub also keeps older gist revisions at <code>https://gist.github.com/</code> plus your gist id, then Revisions.</p>' +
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
            '<div class="row"><label><input id="auto-sync" type="checkbox"' + (vaultGet('autoSync') === '0' ? '' : ' checked') + '> Auto-sync</label>' +
            '<label>Torn pulls every <select id="auto-interval"><option value="1">1 min</option><option value="3">3 min</option><option value="5">5 min</option><option value="10">10 min</option></select></label>' +
            '<button id="save-auto">Save auto-sync</button></div>' +
            '<div class="row"><label>API calls/min <input id="api-rate" type="number" min="10" max="100" value="' + Speed.rates(rateSetting()).maxPerMin + '"></label><button id="save-rate">Save rate</button></div>' +
            '<p class="notice">This is the same apiRateLimit the userscript syncs. Catch-up uses it. Verification stays at 25%. Torn\'s account cap is 100/minute, shared with PDA and the script.</p>' +
            '<p class="notice">User log access is required for lifetime history. A company-only key can still load the overview. <span class="err" id="set-err"></span></p>' +
            '<h3>Not in this dashboard</h3><ul class="notice">' +
            '<li>Quick Train, Train Next, Stat Rotation, and contract step clicks. Those change Torn and stay in the userscript, one press per request.</li>' +
            '<li>Discord posting. The saved config can sync, but this page does not call Discord.</li>' +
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
        const saveAuto = document.getElementById('save-auto');
        if (saveAuto) saveAuto.onclick = () => {
            const box = document.getElementById('auto-sync');
            const sel = document.getElementById('auto-interval');
            vaultSet('autoSync', box && box.checked ? '1' : '0');
            vaultSet('autoInterval', sel ? sel.value : '3');
            state.status = 'Auto-sync saved on this device';
            if (vaultGet('autoSync') === '0') { state.syncState = { kind: 'off', at: Date.now() }; Auto.stop(); }
            else Auto.start();
            render();
        };
        const sel = document.getElementById('auto-interval');
        if (sel) sel.value = vaultGet('autoInterval') || '3';
        const load = document.getElementById('load-company');
        if (load) load.onclick = () => loadCompany().catch(showFail);
        const pull = document.getElementById('pull-life');
        if (pull) pull.onclick = () => pullLifetime().catch(showFail);
        const namesBtn = document.getElementById('resolve-names');
        if (namesBtn) namesBtn.onclick = () => resolveNames().catch(showFail);
        const exp = document.getElementById('cache-export');
        if (exp) exp.onclick = exportCache;
        const imp = document.getElementById('cache-import');
        if (imp) imp.onclick = () => importCache().catch(showFail);
        const clr = document.getElementById('cache-clear');
        if (clr) clr.onclick = () => clearCache().catch(showFail);
        const filter = document.getElementById('apply-filter');
        if (filter) filter.onclick = render;
        const cApply = document.getElementById('c-apply');
        if (cApply) cApply.onclick = render;
        const cNew = document.getElementById('c-new');
        if (cNew) cNew.onclick = () => { state.contractId = 'new'; render(); };
        document.querySelectorAll('[data-open]').forEach(row => {
            row.onclick = () => { state.contractId = row.getAttribute('data-open'); render(); };
        });
        const cClose = document.getElementById('c-close');
        if (cClose) cClose.onclick = () => { state.contractId = ''; render(); };
        const cSave = document.getElementById('c-save');
        if (cSave) cSave.onclick = () => saveOpenContract('Edited', 'Updated terms');
        const cRenew = document.getElementById('c-renew');
        if (cRenew) cRenew.onclick = () => saveOpenContract('Renewed', 'Extended the contract', true);
        const cEnd = document.getElementById('c-end');
        if (cEnd) cEnd.onclick = () => saveOpenContract('Ended', 'Marked inactive', false, true);
        const cDel = document.getElementById('c-delete');
        if (cDel) cDel.onclick = () => {
            if (!window.confirm('Delete this contract? It stays in the gist as deleted so other devices drop it. Nothing is sent to Torn.')) return;
            saveOpenContract('Deleted', 'Marked deleted', false, true, true);
        };
        const cLife = document.getElementById('c-life');
        if (cLife) cLife.onclick = () => { state.lifeFocus = cLife.getAttribute('data-emp') || ''; location.hash = '#lifetime'; };
        const sync = document.getElementById('sync-now');
        if (sync) sync.onclick = () => Auto.once('manual', true).catch(showFail);
        const reverify = document.getElementById('reverify');
        if (reverify) reverify.onclick = () => pullLifetime({ force: true, verifyOnly: true }).catch(showFail);
        const saveRate = document.getElementById('save-rate');
        if (saveRate) saveRate.onclick = () => {
            const rate = Speed.clampRate(document.getElementById('api-rate').value);
            const path = 'set/' + J.enc('apiRateLimit');
            const next = Object.assign({}, state.flat);
            next[path] = rate;
            const ops = J.diff(state.flat, next);
            if (ops.length) {
                state.journal = J.append(state.journal, ops);
                state.flat = next;
                saveJournal();
                Auto.schedulePush();
            }
            applyPace();
            state.status = 'Rate saved locally. Sync publishes it with the other settings.';
            render();
        };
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
    async function loadCompany(opts) {
        opts = opts || {};
        const key = vaultGet('apiKey');
        if (!key) {
            if (!opts.quiet) { state.error = 'Add a Torn API key first. It stays in this browser.'; render(); }
            return;
        }
        state.error = '';
        if (!opts.quiet) { state.status = 'Loading company…'; render(); }
        const attempts = ['profile,employees,detailed,stock,news', 'profile,employees', 'profile'];
        let last = null;
        for (let i = 0; i < attempts.length; i++) {
            try {
                const data = await Torn.call('https://api.torn.com/company/?selections=' + attempts[i] + '&key=' + encodeURIComponent(key), 'other');
                state.company = data;
                vaultSet('company', JSON.stringify(data));
                const snap = { id: new Date().toISOString(), at: Date.now(), company: data };
                state.snapshots = (state.snapshots || []).concat([snap]).slice(-120);
                state.status = 'Company loaded';
                state.error = '';
                saveLife();
                if (!opts.quiet) { location.hash = '#overview'; render(); }
                return;
            } catch (e) {
                last = e;
                if (Number(e.code) === 16 || Number(e.code) === 15) continue;
                throw e;
            }
        }
        throw last || { code: 16, message: 'Access level too low' };
    }
    async function pullLifetime(opts) {
        opts = opts || {};
        const key = vaultGet('apiKey');
        if (!key) { if (opts.quiet) return 0; throw { code: 1, message: 'No API key.' }; }
        const owner = await keyOwner(key);
        if (!opts.quiet) { state.status = 'Reading user log 6263…'; render(); }
        state.speed = speedBook();
        state.speed.ownerId = owner.id || state.speed.ownerId || '';
        applyPace();
        const now = Math.floor(Date.now() / 1000);
        const cap = opts.pageLimit || (opts.quiet && Speed.phase(state.speed, now) === 'verify' ? 1 : (opts.quiet ? 8 : 500));
        let pages = 0;
        while (pages < cap) {
            const job = Speed.nextJob(state.speed, now, { force: !!opts.force, verifyOnly: !!opts.verifyOnly });
            if (!job) break;
            applyPace();
            pages += await runSpeedJob(key, owner, job, cap - pages);
            if (job.phase === 'verify') break;
        }
        state.cursor = { complete: !state.coverage || !state.coverage.open, newest: now, pages: pages };
        vaultSet('cursor', JSON.stringify(state.cursor));
        saveLife();
        state.status = 'Lifetime log updated (' + pages + ' pages)';
        state.error = '';
        await pushLife().catch(() => {});
        if (!opts.quiet) render();
        return pages;
    }
    async function runSpeedJob(key, owner, job, pageLimit) {
        const collected = [];
        let toTs = job.cursorTo == null ? job.to : job.cursorTo;
        let nano = job.nanostamp || '';
        let pages = 0;
        let guard = 0;
        const limit = pageLimit || 500;
        while (guard++ < 500 && pages < limit) {
            const data = await Torn.call(Life.query(key, job.from, toTs, nano), job.phase === 'verify' ? 'verify' : 'catchup');
            const entries = Life.listEntries(data);
            Life.ingest(state.life, entries, owner);
            entries.forEach(e => { const n = Life.normalize(e, owner); if (n) collected.push(n); });
            pages++;
            let oldest = null;
            let oldestCount = 0;
            entries.forEach(e => {
                const ts = Number(e.timestamp);
                if (!ts) return;
                if (oldest == null || ts < oldest) { oldest = ts; oldestCount = 1; }
                else if (ts === oldest) oldestCount++;
            });
            const finished = (oldest != null && oldest <= job.from) || entries.length < 100;
            const next = finished ? null : Life.nextPage(data, {
                toTs: nano ? null : toTs, nanostamp: nano, fromTs: job.from,
                entryCount: entries.length, oldest: oldest, oldestCount: oldestCount, pageSize: 100
            });
            if (!next) {
                if (job.phase === 'verify') {
                    const result = Speed.verify(state.speed, job.rangeId, collected, new Date().toISOString());
                    state.speed = result.book;
                } else {
                    state.speed = Speed.noteFetched(state.speed, job.from, job.to, collected, new Date().toISOString());
                    state.speed = Speed.rememberIds(state.speed, job.from + ':' + job.to, collected);
                }
                saveLife();
                break;
            }
            toTs = next.toTs == null ? toTs : next.toTs;
            nano = next.nanostamp || '';
            state.speed = Speed.noteInterrupted(state.speed, job, { oldest: oldest, cursorTo: toTs, nanostamp: nano, rows: collected, when: new Date().toISOString() });
            saveLife();
            if (pages >= limit) break;
        }
        return pages;
    }
    async function pageLogJob(key, owner, job, pageLimit) {
        let toTs = job.cursorTo == null ? job.to : job.cursorTo;
        let nano = job.nanostamp || '';
        let pages = 0;
        let guard = 0;
        while (guard++ < 500) {
            const data = await Torn.call(Life.query(key, job.from, toTs, nano), job.phase === 'verify' ? 'verify' : 'catchup');
            const entries = Life.listEntries(data);
            Life.ingest(state.life, entries, owner);
            pages++;
            let oldest = null;
            let oldestCount = 0;
            entries.forEach(e => {
                const ts = Number(e.timestamp);
                if (!ts) return;
                if (oldest == null || ts < oldest) { oldest = ts; oldestCount = 1; }
                else if (ts === oldest) oldestCount++;
            });
            const finished = (oldest != null && oldest <= job.from) || entries.length < 100;
            const next = finished ? null : Life.nextPage(data, {
                toTs: nano ? null : toTs, nanostamp: nano, fromTs: job.from,
                entryCount: entries.length, oldest: oldest, oldestCount: oldestCount, pageSize: 100
            });
            if (!next) {
                state.coverage = Coverage.noteCoverage(state.coverage, job, { interrupted: false, oldest: oldest, newest: job.to });
                saveLife();
                break;
            }
            toTs = next.toTs == null ? toTs : next.toTs;
            nano = next.nanostamp || '';
            state.coverage = Coverage.noteCoverage(state.coverage, job, { interrupted: true, oldest: oldest, cursorTo: toTs, nanostamp: nano, newest: job.to });
            saveLife();
            state.status = 'Log page ' + pages + ' (' + job.reason + ')';
            if (pageLimit && pages >= pageLimit) break;
        }
        return pages;
    }
    function ownerFromVault() { return { id: vaultGet('ownerId'), name: vaultGet('ownerName') }; }
    async function keyOwner(key) {
        const data = await Torn.call('https://api.torn.com/user/?selections=basic&key=' + encodeURIComponent(key), 'other');
        const id = String(data.player_id || (data.profile && data.profile.id) || '');
        const name = Life.nameFromProfile(data);
        if (id) vaultSet('ownerId', id);
        if (name) vaultSet('ownerName', name);
        return { id: id, name: name };
    }
    async function resolveNames(opts) {
        opts = opts || {};
        const key = vaultGet('apiKey');
        if (!key) { if (opts.quiet) return; throw { code: 1, message: 'No API key.' }; }
        const cap = opts.limit == null ? 40 : opts.limit;
        const roster = {};
        employees().forEach(e => { if (e.name) { Life.rememberName(state.names, String(e.id), e.name, ''); roster[String(e.id)] = e; } });
        const need = Life.missingNameIds(state.life, state.names, roster);
        if (!opts.quiet) { state.status = 'Looking up ' + Math.min(need.length, cap) + ' names'; render(); }
        for (let i = 0; i < need.length && i < cap; i++) {
            try {
                const data = await Torn.call('https://api.torn.com/user/' + encodeURIComponent(need[i]) + '?selections=profile&key=' + encodeURIComponent(key), 'names');
                const found = Life.nameFromProfile(data);
                if (found) Life.rememberName(state.names, need[i], found, '');
            } catch (e) {
                if (Number(e.code) === 5) throw e;
            }
        }
        saveLife();
        state.status = 'Names updated';
        state.error = '';
        await pushLife().catch(() => {});
        if (!opts.quiet) render();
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
        Auto.schedulePush();
        render();
    }
    async function syncGist(opts) {
        opts = opts || {};
        const token = vaultGet('ghToken');
        const gistId = vaultGet('gistId');
        if (!token || !gistId) {
            if (!opts.quiet) { state.error = 'Add a GitHub token and gist id. They stay in this browser.'; render(); }
            return;
        }
        state.status = 'Reading gist…';
        const remote = await Sync.readChanged(token, gistId, state.gistFiles);
        const merged = Sync.integrate(state.journal, remote.files);
        const edits = window.TCMRepair.localEdits(J, merged.flat, state.flat);
        if (remote.unchanged && !edits.length) {
            persistUsage(Usage.mergeScript(Usage.fresh(), remote.files, Date.now()));
            state.status = 'Synced';
            state.error = '';
            if (!opts.quiet) render();
            else { paintPill(); paintMeter(); }
            return { unchanged: true };
        }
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
        state.names = Object.assign(state.names || {}, Life.mergeNames(remote.files));
        state.speed = Speed.mergeClaims(speedBook(), remote.files, ownerFromVault().id);
        const localLife = Life.mergeFiles(lifeFileMap());
        Life.ingest(state.life, Object.keys(localLife).map(id => localLife[id]), ownerFromVault());
        state.gistFiles = { files: remote.files, fileMeta: remote.fileMeta || {}, revision: remote.revision || '', updated: remote.updated || '' };
        persistUsage(Usage.mergeScript(Usage.fresh(), remote.files, Date.now()));
        saveJournal();
        saveLife();
        await Sync.pushJournal(token, gistId, state.journal);
        await pushLife();
        state.status = 'Synced';
        state.error = '';
        if (!opts.quiet) render();
        else paintPill();
        const ver = document.getElementById('dash-version');
        if (ver) ver.textContent = 'v' + TCM_DASH_VERSION;
        return { changed: true };
    }
    function paintLive() {
        const name = location.hash.replace('#', '') || 'overview';
        if (name === 'settings') return;
        const active = document.activeElement;
        const main = document.getElementById('main');
        if (main && active && main.contains(active)) {
            const tag = active.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        }
        render();
    }
    let lastFullPull = 0;
    async function autoCycle(reason) {
        await Cache.save(bundle());
        const problems = [];
        const fullReasons = { interval: 1, manual: 1, open: 1 };
        const stale = Date.now() - lastFullPull > 60000;
        const wantFull = !!fullReasons[reason] || ((reason === 'focus' || reason === 'visible' || reason === 'online') && stale);
        async function step(name, fn) {
            try { await fn(); }
            catch (e) {
                const code = Number(e && e.code);
                const message = (e && (e.message || e.msg)) || 'failed';
                problems.push(name + ': ' + message);
                if (code === 5 || code === -2 || code === -1 || code === 0) {
                    const wrapped = { code: code, message: name + ': ' + message };
                    throw wrapped;
                }
            }
        }
        let gistChanged = false;
        await step('gist', async () => {
            if (vaultGet('ghToken') && vaultGet('gistId')) {
                const result = await syncGist({ quiet: true });
                if (result && result.changed) gistChanged = true;
            }
        });
        if (gistChanged) paintLive();
        if (!wantFull) {
            if (problems.length) {
                state.error = problems.join(' · ');
                return { softError: state.error };
            }
            state.error = '';
            return null;
        }
        lastFullPull = Date.now();
        await step('company', async () => {
            if (vaultGet('apiKey')) await loadCompany({ quiet: true });
        });
        await step('logs', async () => {
            if (vaultGet('apiKey')) await pullLifetime({ quiet: true });
        });
        await step('names', async () => {
            if (vaultGet('apiKey')) await resolveNames({ quiet: true, limit: 3 });
        });
        paintLive();
        if (problems.length) {
            state.error = problems.join(' · ');
            render();
            return { softError: state.error };
        }
        state.error = '';
        return null;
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
        const who = ownerFromVault();
        const parts = Life.shard(deviceId(), state.life, { ownerId: who.id, ownerName: who.name });
        parts.push(Life.namesFile(deviceId(), state.names || {}));
        const files = {};
        parts.forEach(p => { files[p.name] = JSON.stringify(p.body); });
        return files;
    }
    async function pushLife() {
        const token = vaultGet('ghToken');
        const gistId = vaultGet('gistId');
        if (!token || !gistId) return;
        const who = ownerFromVault();
        const parts = Life.shard(deviceId(), state.life, { ownerId: who.id, ownerName: who.name });
        parts.push(Life.namesFile(deviceId(), state.names || {}));
        parts.push(Speed.verifyFile(deviceId(), ownerFromVault().id, speedBook()));
        await Sync.pushLife(token, gistId, parts);
    }
    function exportCache() {
        const include = !!(document.getElementById('cache-secrets') && document.getElementById('cache-secrets').checked);
        const body = Cache.exportBundle(bundle(), { includeSecrets: include, secrets: [vaultGet('apiKey'), vaultGet('ghToken')] });
        const blob = new Blob([JSON.stringify(body)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'tcm-cache.json';
        a.click();
    }
    async function importCache() {
        const input = document.getElementById('cache-file');
        const file = input && input.files && input.files[0];
        if (!file) throw new Error('Choose a cache file first.');
        const text = await file.text();
        const data = JSON.parse(text);
        applyBundle(data);
        if (!state.journal) state.journal = J.emptyJournal(deviceId());
        saveJournal();
        saveLife();
        state.status = 'Cache imported on this device';
        state.error = '';
        render();
    }
    async function clearCache() {
        if (!window.confirm('Clear the local cache on this device? The gist is not changed.')) return;
        await Cache.clear();
        state.life = {};
        state.names = {};
        state.coverage = null;
        state.snapshots = [];
        state.company = null;
        state.flat = {};
        state.journal = J.emptyJournal(deviceId());
        state.conflicts = [];
        state.gistFiles = null;
        state.cacheInfo = Cache.statusFrom(bundle());
        vaultSet('life', '{}');
        vaultSet('names', '{}');
        vaultSet('coverage', 'null');
        vaultSet('company', 'null');
        vaultSet('journal', JSON.stringify(state.journal));
        vaultSet('flat', '{}');
        state.status = 'Local cache cleared';
        state.error = '';
        render();
    }

    const usageChannel = (typeof BroadcastChannel === 'function') ? new BroadcastChannel('tcm-api-usage') : null;
    if (usageChannel) {
        usageChannel.onmessage = function (ev) {
            const data = ev && ev.data;
            if (!data || data.type !== 'usage' || !data.bag) return;
            state.usage = Usage.trim(data.bag);
            paintMeter();
        };
    }
    const meterBtn = document.getElementById('api-meter-btn');
    if (meterBtn) meterBtn.onclick = function () {
        const pop = document.getElementById('api-meter-pop');
        if (!pop) return;
        pop.hidden = !pop.hidden;
        meterBtn.setAttribute('aria-expanded', pop.hidden ? 'false' : 'true');
        paintMeter();
    };
    setInterval(paintMeter, 1000);
    const channel = (typeof BroadcastChannel === 'function') ? new BroadcastChannel('tcm-dash') : null;
    const Auto = window.TCMAutoSync.create({
        intervalMs: function () { return (Number(vaultGet('autoInterval')) || 3) * 60000; },
        watchMs: function () { return 15000; },
        pushDelayMs: 5000,
        enabled: function () { return vaultGet('autoSync') !== '0'; },
        visible: function () { return document.visibilityState !== 'hidden'; },
        online: function () { return navigator.onLine !== false; },
        locks: (typeof navigator !== 'undefined' && navigator.locks) ? navigator.locks : null,
        channel: channel,
        onPeer: function () {
            Cache.load().then(function (saved) {
                if (!saved) return;
                applyBundle(saved);
                if (!state.journal) state.journal = J.emptyJournal(deviceId());
                render();
            }).catch(function () {});
        },
        onStatus: function (row) { state.syncState = row; paintPill(); },
        run: function () { return autoCycle(); }
    });

    window.TCM_DASH_VERSION = TCM_DASH_VERSION;
    function busyNow() {
        return (state.writes || 0) > 0 || (state.syncState && state.syncState.kind === 'syncing');
    }
    function showUpdateBanner(waiting) {
        const banner = document.getElementById('update-banner');
        if (!banner) return;
        banner.hidden = false;
        const why = waiting ? ' A save is in progress, so this tab will reload when that write finishes.' : '';
        banner.innerHTML = 'Update available (' + esc(state.remoteVersion || '') + ').' + why + ' <button type="button" id="update-reload">Reload</button>';
        const btn = document.getElementById('update-reload');
        if (btn) btn.onclick = function () {
            if (busyNow()) { showUpdateBanner(true); return; }
            location.reload();
        };
    }
    function offerUpdate() {
        if (!state.remoteVersion) return;
        let reloaded = '';
        try { reloaded = sessionStorage.getItem('tcmDash.reloadFor') || ''; } catch (e) { reloaded = ''; }
        const opts = { busy: busyNow(), reloaded: reloaded === state.remoteVersion };
        const Update = window.TCMUpdate;
        const action = Update
            ? Update.decide(TCM_DASH_VERSION, state.remoteVersion, opts)
            : (state.remoteVersion === TCM_DASH_VERSION ? 'none' : (opts.busy || opts.reloaded ? 'banner' : 'reload'));
        if (action === 'reload') {
            try { sessionStorage.setItem('tcmDash.reloadFor', state.remoteVersion); } catch (e) {}
            location.reload();
            return;
        }
        if (action === 'banner') showUpdateBanner(!!opts.busy);
    }
    function checkVersion() {
        fetch('version.json?ts=' + Date.now(), { cache: 'no-store' }).then(function (res) { return res.json(); }).then(function (data) {
            if (!data || !data.version || data.version === TCM_DASH_VERSION) return;
            state.remoteVersion = data.version;
            state.updateReady = true;
            offerUpdate();
        }).catch(function () {});
    }
    loadLocal();
    window.addEventListener('hashchange', render);
    window.addEventListener('focus', function () { checkVersion(); Auto.kick('focus'); });
    window.addEventListener('online', function () { Auto.kick('online'); });
    document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'hidden') Auto.stop();
        else { Auto.kick('visible'); Auto.arm(); }
    });
    render();
    Cache.persist().catch(() => {});
    Cache.load().then(saved => {
        if (saved) {
            const has = saved.company || (saved.journal && saved.flat && Object.keys(saved.flat).length) || Object.keys(saved.life || {}).length;
            if (has) {
                applyBundle(saved);
                if (!state.journal) state.journal = J.emptyJournal(deviceId());
                render();
            }
        }
        Auto.start();
    }).catch(() => { Auto.start(); });
    if ('serviceWorker' in navigator) {
        try {
            let hadController = !!(navigator.serviceWorker.controller);
            navigator.serviceWorker.addEventListener('controllerchange', function () {
                if (!hadController) { hadController = true; return; }
                state.updateReady = true;
                state.remoteVersion = state.remoteVersion || 'newer';
                offerUpdate();
            });
            navigator.serviceWorker.addEventListener('message', function (ev) {
                if (!ev.data || ev.data.type !== 'update') return;
                if (ev.data.version) state.remoteVersion = ev.data.version;
                state.updateReady = true;
                offerUpdate();
            });
            const ready = navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
            if (ready && ready.then) ready.then(function (reg) { if (reg && reg.update) reg.update(); }).catch(function () {});
        } catch (e) {}
        checkVersion();
    }
})();
