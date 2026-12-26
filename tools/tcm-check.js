#!/usr/bin/env node
'use strict';
// Single required check before committing TCM.
//   node tools/tcm-check.js
//
// Runs every automated test in tools/, then deterministic static guardrails.
// Each guardrail failure names the root cause and what to do instead.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const toolsDir = __dirname;

function read(rel) {
    return fs.readFileSync(path.join(root, rel), 'utf8');
}

function fail(name, cause, instead) {
    return { name: name, ok: false, cause: cause, instead: instead };
}

function pass(name, detail) {
    return { name: name, ok: true, detail: detail || '' };
}

function listTests() {
    const names = fs.readdirSync(toolsDir).filter(function (name) {
        return name === 'tcm-boot-check.js' ||
            name === 'tcm-sync-harness.js' ||
            /^tcm-.*-test\.js$/.test(name);
    }).sort();
    return names.map(function (name) { return path.join('tools', name); });
}

function runNode(args, opts) {
    return spawnSync(process.execPath, args, Object.assign({
        cwd: root,
        encoding: 'utf8',
        env: process.env
    }, opts || {}));
}

function runTests() {
    const tests = listTests();
    const results = [];
    tests.forEach(function (rel) {
        process.stdout.write('\n== test ' + rel + ' ==\n');
        const ran = runNode([rel], { stdio: 'inherit' });
        const ok = ran.status === 0;
        results.push({
            name: rel,
            ok: ok,
            cause: ok ? '' : (rel + ' exited ' + (ran.status == null ? 'from a signal' : ran.status)),
            instead: ok ? '' : 'Fix the failing assertions in that test or the product code it covers, then re-run node tools/tcm-check.js.'
        });
        if (!ok) process.stderr.write('FAIL ' + rel + '\n');
        else process.stdout.write('PASS ' + rel + '\n');
    });
    return results;
}

function userscriptVersion(src) {
    const header = src.match(/\/\/ @version\s+(\S+)/);
    return header ? header[1] : '';
}

function dashNumeric(version) {
    return String(version || '').replace(/-beta$/i, '').replace(/-alpha$/i, '');
}

function checkSyntax() {
    const files = [
        'Torn_Company_Manager.user.js',
        'dashboard/app.js',
        'dashboard/sw.js'
    ];
    fs.readdirSync(path.join(root, 'dashboard', 'lib')).forEach(function (name) {
        if (name.endsWith('.js')) files.push('dashboard/lib/' + name);
    });
    for (let i = 0; i < files.length; i++) {
        const ran = runNode(['--check', files[i]]);
        if (ran.status !== 0) {
            return fail(
                'syntax',
                files[i] + ' is not valid JavaScript: ' + String(ran.stderr || ran.stdout || '').trim(),
                'Fix the syntax error in that file. Do not commit a userscript or dashboard file that node --check rejects.'
            );
        }
    }
    return pass('syntax', files.length + ' files');
}

function checkVersions() {
    const src = read('Torn_Company_Manager.user.js');
    const min = read('Torn_Company_Manager.min.user.js');
    const scriptVer = userscriptVersion(src);
    const constMatch = src.match(/VERSION:\s*'([^']+)'/);
    const constVer = constMatch ? constMatch[1] : '';
    const minVer = userscriptVersion(min);
    let dashVer = '';
    try {
        dashVer = JSON.parse(read('dashboard/version.json')).version;
    } catch (e) {
        return fail(
            'version-alignment',
            'dashboard/version.json is missing or not JSON.',
            'Write dashboard/version.json as { "version": "<numeric>" } using the userscript version without the -beta suffix.'
        );
    }
    const dashBare = dashNumeric(scriptVer);
    const appVer = (read('dashboard/app.js').match(/TCM_DASH_VERSION\s*=\s*'([^']+)'/) || [])[1] || '';
    const html = read('dashboard/index.html');
    const metaVer = (html.match(/name="tcm-dashboard-version"\s+content="([^"]+)"/) || [])[1] || '';
    const pillVer = (html.match(/id="dash-version"[^>]*>v([^<]+)</) || [])[1] || '';
    const sw = read('dashboard/sw.js');
    const swCache = (sw.match(/tcm-shell-([0-9.]+)/) || [])[1] || '';
    const swMsg = (sw.match(/version:\s*'([^']+)'/) || [])[1] || '';
    const readme = (read('README.md').match(/\*\*Version:\*\*\s+(\S+)/) || [])[1] || '';
    const install = (read('INSTALL.md').match(/\*\*Version:\*\*\s+(\S+)/) || [])[1] || '';
    const upload = (read('UPLOAD_SCRIPT.md').match(/Current release:\s+\*\*([^*]+)\*\*/) || [])[1] || '';

    const problems = [];
    if (!scriptVer) problems.push('Torn_Company_Manager.user.js has no // @version header');
    if (constVer !== scriptVer) problems.push('TCM.VERSION is ' + constVer + ' but @version is ' + scriptVer);
    if (minVer !== scriptVer) problems.push('minified @version is ' + minVer + ' but source @version is ' + scriptVer);
    if (dashVer !== dashBare) problems.push('dashboard/version.json is ' + dashVer + ' but userscript numeric version is ' + dashBare);
    if (appVer !== dashBare) problems.push('dashboard/app.js TCM_DASH_VERSION is ' + appVer);
    if (metaVer !== dashBare) problems.push('dashboard/index.html meta tcm-dashboard-version is ' + metaVer);
    if (pillVer !== dashBare) problems.push('dashboard/index.html version pill is ' + pillVer);
    if (swCache !== dashBare) problems.push('dashboard/sw.js cache name uses ' + swCache);
    if (swMsg !== dashBare) problems.push('dashboard/sw.js update message uses ' + swMsg);
    if (readme !== scriptVer) problems.push('README.md version is ' + readme);
    if (install !== scriptVer) problems.push('INSTALL.md version is ' + install);
    if (upload !== scriptVer) problems.push('UPLOAD_SCRIPT.md current release is ' + upload);

    if (problems.length) {
        return fail(
            'version-alignment',
            problems.join('; ') + '.',
            'Keep one release number everywhere: userscript @version and TCM.VERSION (with -beta), minified @version, README.md, INSTALL.md, UPLOAD_SCRIPT.md, and the dashboard files without the suffix (version.json, app.js, index.html, sw.js). Rebuild the min file after a source version change.'
        );
    }
    return pass('version-alignment', scriptVer);
}

function trackedFiles() {
    const ran = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' });
    if (ran.status !== 0) {
        return fs.readdirSync(root).filter(function (name) { return name !== 'node_modules' && name !== '.git'; });
    }
    return ran.stdout.split('\0').filter(Boolean);
}

function checkSecrets() {
    const patterns = [
        { re: /\bghp_[A-Za-z0-9]{36,}\b/g, kind: 'GitHub classic token' },
        { re: /\bgithub_pat_[A-Za-z0-9_]{40,}\b/g, kind: 'GitHub fine-grained token' },
        { re: /\bgh[our]_[A-Za-z0-9]{36,}\b/g, kind: 'GitHub token' },
        { re: /\bghs_[A-Za-z0-9]{36,}\b/g, kind: 'GitHub app token' }
    ];
    const hits = [];
    trackedFiles().forEach(function (rel) {
        if (rel === 'tools/tcm-check.js') return;
        let text;
        try { text = read(rel); } catch (e) { return; }
        patterns.forEach(function (p) {
            p.re.lastIndex = 0;
            if (p.re.test(text)) hits.push(rel + ' contains a ' + p.kind);
        });
    });
    if (hits.length) {
        return fail(
            'no-hardcoded-tokens',
            hits.join('; ') + '.',
            'Remove the secret from the tracked file. Torn API keys and Gist tokens stay in local script or browser storage only. Never commit them, write them to the gist, or put them in a URL. Use obvious fakes in tests (short strings such as ghp_secret), not real token shapes.'
        );
    }
    return pass('no-hardcoded-tokens');
}

function checkMinSync() {
    let terserPath;
    try { terserPath = require.resolve('terser'); } catch (e) {
        return fail(
            'min-userscript-sync',
            'terser is not installed, so the minified userscript cannot be checked.',
            'Install terser (npm install terser) and re-run node tools/tcm-check.js. After editing Torn_Company_Manager.user.js, rebuild with node tools/build-min-userscript.js and commit Torn_Company_Manager.min.user.js.'
        );
    }
    const tmp = path.join(os.tmpdir(), 'tcm-min-check-' + process.pid + '.user.js');
    const ran = runNode([path.join('tools', 'build-min-userscript.js'), path.join(root, 'Torn_Company_Manager.user.js'), tmp]);
    if (ran.status !== 0) {
        try { fs.unlinkSync(tmp); } catch (e) {}
        return fail(
            'min-userscript-sync',
            'node tools/build-min-userscript.js failed: ' + String(ran.stderr || ran.stdout || '').trim(),
            'Fix the userscript so terser can minify it, then rebuild Torn_Company_Manager.min.user.js.'
        );
    }
    const built = fs.readFileSync(tmp);
    const committed = fs.readFileSync(path.join(root, 'Torn_Company_Manager.min.user.js'));
    try { fs.unlinkSync(tmp); } catch (e) {}
    if (!built.equals(committed)) {
        return fail(
            'min-userscript-sync',
            'Torn_Company_Manager.min.user.js does not match a fresh minify of Torn_Company_Manager.user.js (terser at ' + terserPath + ').',
            'Run node tools/build-min-userscript.js and commit the updated min file together with the source. Do not hand-edit the minified file.'
        );
    }
    return pass('min-userscript-sync');
}

function productionFiles() {
    return trackedFiles().filter(function (rel) {
        return rel === 'Torn_Company_Manager.user.js' ||
            rel === 'Torn_Company_Manager.min.user.js' ||
            rel.indexOf('dashboard/') === 0;
    });
}

function checkNoSheets() {
    const banned = [
        { needle: 'script.google.com', why: 'Google Apps Script endpoint' },
        { needle: 'sheets.googleapis.com', why: 'Google Sheets API host' },
        { needle: 'GoogleSync', why: 'removed Sheets sync object' },
        { needle: 'syncSheets', why: 'removed Sheets sync function' }
    ];
    const hits = [];
    productionFiles().forEach(function (rel) {
        const text = read(rel);
        banned.forEach(function (b) {
            if (text.indexOf(b.needle) >= 0) hits.push(rel + ' still contains ' + b.needle + ' (' + b.why + ')');
        });
        if (rel.indexOf('.user.js') >= 0 && /\/\/ @connect\s+\S*google/i.test(text)) {
            hits.push(rel + ' grants @connect to a Google host');
        }
    });
    if (hits.length) {
        return fail(
            'no-google-sheets',
            hits.join('; ') + '.',
            'Google Sheets export was removed and must not return. Delete the Sheets call or @connect. Leave leftover gist fold fields goog/ and google_sync_cfg alone so older installs still load; do not add a new write path for them.'
        );
    }
    return pass('no-google-sheets');
}

function checkDashboardHosts() {
    const torn = read('dashboard/lib/torn.js');
    if (torn.indexOf("const HOST = 'api.torn.com'") < 0 || torn.indexOf('Blocked non-API host') < 0) {
        return fail(
            'dashboard-hosts',
            'dashboard/lib/torn.js no longer pins Torn calls to api.torn.com.',
            'Keep the dashboard Torn client on api.torn.com only. Gameplay stays in the userscript, one manual click at a time. Do not fetch www.torn.com from the dashboard.'
        );
    }
    const sync = read('dashboard/lib/sync.js');
    if (sync.indexOf('Blocked non-GitHub host') < 0) {
        return fail(
            'dashboard-hosts',
            'dashboard/lib/sync.js no longer rejects non-GitHub hosts.',
            'Gist traffic must stay on api.github.com and gist.githubusercontent.com. Restore the host check in dashboard/lib/sync.js.'
        );
    }
    const dashJs = productionFiles().filter(function (rel) {
        return rel.indexOf('dashboard/') === 0 && rel.endsWith('.js');
    });
    const bad = [];
    dashJs.forEach(function (rel) {
        const text = read(rel);
        if (text.indexOf('www.torn.com') < 0) return;
        const lines = text.split(/\n/);
        lines.forEach(function (line, idx) {
            if (line.indexOf('www.torn.com') < 0) return;
            const gameplayCall = /fetch\s*\(|Torn\.call\s*\(|XMLHttpRequest|GM_xmlhttpRequest/.test(line);
            const allowedLink = /href=["']https:\/\/www\.torn\.com\//.test(line);
            if (gameplayCall || !allowedLink) {
                bad.push(rel + ':' + (idx + 1));
            }
        });
    });
    if (bad.length) {
        return fail(
            'dashboard-hosts',
            'Dashboard JavaScript mentions www.torn.com outside a plain company-page link: ' + bad.join(', ') + '.',
            'The dashboard may link to the Torn company page. It must not request www.torn.com. Trains and position changes stay in the userscript, one fresh click per action.'
        );
    }
    return pass('dashboard-hosts');
}

function checkReleaseBranchDocs() {
    const upload = read('UPLOAD_SCRIPT.md');
    const readme = read('README.md');
    if (upload.indexOf('Morrakiu-TCM-Beta') < 0 || readme.indexOf('Morrakiu-TCM-Beta') < 0) {
        return fail(
            'release-branch',
            'README.md or UPLOAD_SCRIPT.md no longer names Morrakiu-TCM-Beta as the release branch.',
            'Install and auto-update URLs must stay on Morrakiu-TCM-Beta. Do not recreate Morrakiu-TCM-Alpha or point releases at another branch.'
        );
    }
    if (/active Alpha release/i.test(readme) && readme.indexOf('There is no active Alpha release') < 0) {
        return fail(
            'release-branch',
            'README.md talks about an active Alpha release.',
            'There is no active Alpha release. Keep shipping from Morrakiu-TCM-Beta only.'
        );
    }
    return pass('release-branch');
}

function runGuardrails() {
    const checks = [
        checkSyntax,
        checkVersions,
        checkSecrets,
        checkMinSync,
        checkNoSheets,
        checkDashboardHosts,
        checkReleaseBranchDocs
    ];
    const results = [];
    process.stdout.write('\n== static guardrails ==\n');
    checks.forEach(function (fn) {
        const result = fn();
        results.push(result);
        if (result.ok) {
            process.stdout.write('PASS ' + result.name + (result.detail ? ' (' + result.detail + ')' : '') + '\n');
        } else {
            process.stderr.write('FAIL ' + result.name + '\n');
            process.stderr.write('Root cause: ' + result.cause + '\n');
            process.stderr.write('What to do instead: ' + result.instead + '\n');
        }
    });
    return results;
}

function summarize(testResults, guardResults) {
    const testsFailed = testResults.filter(function (r) { return !r.ok; });
    const guardsFailed = guardResults.filter(function (r) { return !r.ok; });
    process.stdout.write('\n== summary ==\n');
    process.stdout.write('Tests: ' + (testResults.length - testsFailed.length) + '/' + testResults.length + ' passed\n');
    process.stdout.write('Guardrails: ' + (guardResults.length - guardsFailed.length) + '/' + guardResults.length + ' passed\n');
    if (testsFailed.length || guardsFailed.length) {
        process.stderr.write('TCM CHECK FAILED\n');
        testsFailed.forEach(function (r) {
            process.stderr.write('- ' + r.name + ': ' + r.cause + ' ' + r.instead + '\n');
        });
        guardsFailed.forEach(function (r) {
            process.stderr.write('- ' + r.name + ': ' + r.cause + ' What to do instead: ' + r.instead + '\n');
        });
        process.exit(1);
    }
    process.stdout.write('TCM CHECK PASSED\n');
    process.exit(0);
}

const testResults = runTests();
const guardResults = runGuardrails();
summarize(testResults, guardResults);
