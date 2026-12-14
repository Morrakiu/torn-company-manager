/* Gist schema 2 as this browser's own device. Writes only tcm-j-<id>.json,
   tcm-b-<id>.json when missing, and tcm-life-<id>*.json. Never sends secrets. */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.TCMSync = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    function assertGithub(url) {
        const u = new URL(url);
        if (u.protocol !== 'https:' || (u.host !== 'api.github.com' && u.host !== 'gist.githubusercontent.com')) throw new Error('Blocked non-GitHub host');
        return u.toString();
    }
    function scrub(text, secrets) {
        let out = String(text || '');
        (secrets || []).forEach(s => {
            if (s && s.length > 6) out = out.split(s).join('[redacted]');
        });
        return out;
    }
    function parseFiles(fileMap) {
        const bases = [];
        const journals = [];
        Object.keys(fileMap || {}).forEach(name => {
            let parsed = null;
            try { parsed = JSON.parse(fileMap[name]); } catch (e) { parsed = null; }
            if (!parsed || parsed.schema !== 2) return;
            if (name.indexOf('tcm-b-') === 0 && parsed.kind === 'base' && parsed.flat && parsed.legacyHash) bases.push(parsed);
            if (name.indexOf('tcm-j-') === 0 && parsed.deviceId) journals.push(parsed);
        });
        return { bases: bases, journals: journals };
    }
    function create(opts) {
        const J = opts.journal;
        const fetchImpl = opts.fetch;
        async function gh(token, method, url, body, rawText) {
            const safe = assertGithub(url);
            const res = await fetchImpl(safe, {
                method: method,
                headers: {
                    Accept: 'application/vnd.github+json',
                    Authorization: 'Bearer ' + token,
                    'X-GitHub-Api-Version': '2022-11-28',
                    'Content-Type': 'application/json'
                },
                body: body ? JSON.stringify(body) : undefined
            });
            const text = await res.text();
            let data = null;
            try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
            if (!res.ok) {
                const msg = (data && data.message) || ('GitHub HTTP ' + res.status);
                throw new Error(scrub(msg, [token]));
            }
            return rawText ? text : data;
        }
        function fileHash(text) {
            let h = 5381;
            const s = String(text || '');
            for (let i = 0; i < s.length; i++) h = ((h << 5) + h) ^ s.charCodeAt(i);
            return (h >>> 0).toString(16);
        }
        async function readGist(token, gistId) {
            const data = await gh(token, 'GET', 'https://api.github.com/gists/' + encodeURIComponent(gistId));
            const files = {};
            Object.keys(data.files || {}).forEach(name => {
                const f = data.files[name];
                if (f && typeof f.content === 'string') files[name] = f.content;
            });
            return { files: files, updated: data.updated_at || '' };
        }
        async function readChanged(token, gistId, cached) {
            const commits = await gh(token, 'GET', 'https://api.github.com/gists/' + encodeURIComponent(gistId) + '/commits?per_page=1');
            const latest = Array.isArray(commits) && commits[0] ? (commits[0].version || '') : '';
            if (cached && cached.revision && latest && cached.revision === latest && cached.files) {
                return { files: cached.files, updated: cached.updated || '', revision: latest, unchanged: true, fileMeta: cached.fileMeta || {} };
            }
            const data = await gh(token, 'GET', 'https://api.github.com/gists/' + encodeURIComponent(gistId));
            const files = {};
            const fileMeta = {};
            const names = Object.keys(data.files || {});
            for (let i = 0; i < names.length; i++) {
                const name = names[i];
                const f = data.files[name];
                if (!f) continue;
                const prev = cached && cached.fileMeta && cached.fileMeta[name];
                const prevBody = cached && cached.files && cached.files[name];
                if (f.truncated && prev && prevBody != null && Number(prev.size) === Number(f.size)) {
                    files[name] = prevBody;
                    fileMeta[name] = { size: Number(f.size) || 0, hash: prev.hash || fileHash(prevBody), skipped: true };
                    continue;
                }
                let content = typeof f.content === 'string' ? f.content : '';
                if (f.truncated && f.raw_url) content = await gh(token, 'GET', f.raw_url, null, true);
                files[name] = content;
                fileMeta[name] = { size: Number(f.size) || content.length, hash: fileHash(content) };
            }
            return { files: files, updated: data.updated_at || '', revision: latest, unchanged: false, fileMeta: fileMeta };
        }
        function integrate(local, remoteFiles) {
            const parsed = parseFiles(remoteFiles);
            const others = parsed.journals.filter(j => j.deviceId !== local.deviceId);
            let journal = J.observe(local, others);
            const folded = J.fold(parsed.bases, others.concat([journal]));
            return { journal: journal, flat: folded.flat, conflicts: folded.conflicts, bases: parsed.bases };
        }
        function pushJournal(token, gistId, journal) {
            const name = 'tcm-j-' + journal.deviceId + '.json';
            const files = {};
            files[name] = { content: J.canonical(journal) };
            return gh(token, 'PATCH', 'https://api.github.com/gists/' + encodeURIComponent(gistId), { files: files });
        }
        function pushLife(token, gistId, parts) {
            const files = {};
            (parts || []).forEach(p => { files[p.name] = { content: J.canon(p.body) }; });
            if (!Object.keys(files).length) return Promise.resolve(null);
            return gh(token, 'PATCH', 'https://api.github.com/gists/' + encodeURIComponent(gistId), { files: files });
        }
        async function listRevisions(token, gistId) {
            const data = await gh(token, 'GET', 'https://api.github.com/gists/' + encodeURIComponent(gistId) + '/commits');
            return Array.isArray(data) ? data : [];
        }
        async function readRevision(token, gistId, sha) {
            const data = await gh(token, 'GET', 'https://api.github.com/gists/' + encodeURIComponent(gistId) + '/' + encodeURIComponent(sha));
            const files = {};
            Object.keys(data.files || {}).forEach(name => {
                const f = data.files[name];
                if (f && typeof f.content === 'string') files[name] = f.content;
            });
            return { files: files, updated: data.updated_at || '', sha: sha };
        }
        async function backupFiles(token, gistId, files, note) {
            const stamp = new Date().toISOString().replace(/[:.]/g, '-');
            const name = 'tcm-backup-' + stamp + '.json';
            const snapshot = { at: new Date().toISOString(), note: note || 'Manual backup', files: files };
            await gh(token, 'PATCH', 'https://api.github.com/gists/' + encodeURIComponent(gistId), { files: { [name]: { content: JSON.stringify(snapshot) } } });
            return name;
        }
        async function patchNamed(token, gistId, named) {
            const files = {};
            Object.keys(named || {}).forEach(name => { files[name] = { content: named[name] }; });
            return gh(token, 'PATCH', 'https://api.github.com/gists/' + encodeURIComponent(gistId), { files: files });
        }
        return { readGist: readGist, readChanged: readChanged, fileHash: fileHash, integrate: integrate, pushJournal: pushJournal, pushLife: pushLife, parseFiles: parseFiles, scrub: scrub, assertGithub: assertGithub, listRevisions: listRevisions, readRevision: readRevision, backupFiles: backupFiles, patchNamed: patchNamed };
    }
    return { create: create, parseFiles: parseFiles, scrub: scrub, assertGithub: assertGithub };
});
