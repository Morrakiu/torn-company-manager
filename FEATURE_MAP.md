# TCM feature map

Company-director view of Torn Company Manager on branch `Morrakiu-TCM-Beta`. Each entry says what the feature is, how the director reaches it, and what proves it works.

Automated proof is a named script under `tools/`. Manual proof needs a real Torn account, Tampermonkey or Torn PDA, and usually a private Gist. The stand-in DOM tests are not Torn PDA and not a live company page.

Run everything automated with:

```bash
node tools/tcm-check.js
```

## Userscript panel

The script injects a floating **Company Manager** panel on Torn pages (`Torn_Company_Manager.user.js`). Open it from the launcher. Categories: **Management**, **Expansion**, **Training**, **Multi-Co**. The gear opens Settings. Limited (non-director) keys hide director-only tabs.

### Boot and hosts

- **What:** Panel and launcher appear on desktop Tampermonkey and Torn PDA, including when the document is still loading.
- **Reach:** Install the Beta raw userscript, open `https://www.torn.com/companies.php`.
- **Automated:** `node tools/tcm-boot-check.js` (also `node tools/tcm-boot-check.js Torn_Company_Manager.min.user.js`).
- **Manual:** Update from the Beta raw URL in Tampermonkey and Torn PDA. The panel opens on `companies.php`.

### API key

- **What:** Torn API key stored on this device only. Company data needs company access. Training history needs user log access. Torn PDA may inject a key; plain, base64, and `GMV2_` wrappers are accepted. A rejected key (Torn code 2) is reported and not deleted.
- **Reach:** Settings → API Key, or PDA injection.
- **Automated:** `node tools/tcm-api-key-test.js`.
- **Manual:** Refresh with a key that can read user logs, then with a key that cannot, and confirm the training-log warning.

### Management → Overview

- **What:** Company rating, popularity, efficiency, environment, trains left, daily net, and employee effectiveness.
- **Reach:** Panel → Management → Overview.
- **Automated:** Boot check proves the panel loads. No dedicated overview DOM test.
- **Manual:** After a successful refresh, Overview shows live company numbers from the Torn API.

### Management → Finance

- **What:** Snapshot history, gross/net, tax collection reload, and paid-contract records.
- **Reach:** Panel → Management → Finance.
- **Automated:** None beyond boot.
- **Manual:** Refresh once so today's snapshot exists, then open Finance.

### Management → Stock

- **What:** Current stock, performance (when the company type has no fixed prices), and price experiments. Shown only when the key can read stock.
- **Reach:** Panel → Management → Stock.
- **Automated:** None beyond boot.
- **Manual:** With a stock-capable director key, Stock appears and lists items.

### Expansion → Advice, Optimize, Projections, Benchmark

- **What:** Advice lists recommendations (addiction / inactivity thresholds). Optimize is EE-only position planning, plus EE Performance, Hiring, and Role Planner. Projections estimate trains to the next tier. Benchmark compares this company with others of the same type.
- **Reach:** Panel → Expansion → the named tab.
- **Automated:** None beyond boot.
- **Manual:** Director key, company loaded, each tab renders without a tab-failed error. Benchmark crawl stays in the script; the web dashboard does not run it.

### Training → Training (rotation)

- **What:** Daily train budget, who to train, weekly targets, and the on-panel training log. Weekly target buttons save local planning data; they do not send a company train.
- **Reach:** Panel → Training → Training.
- **Automated:** `node tools/tcm-log-page-test.js` covers training-log paging and version ranking used when importing `/v2/user/log` type 6263.
- **Manual:** Import or refresh the training log. A key without log access shows the warning.

### Training → Contracts

- **What:** Calculator and Train Sales. A training contract can store a preferred stat (MAN, INT, or END). Blank means that employee is never moved for the contract.
- **Reach:** Panel → Training → Contracts.
- **Automated:** `node tools/tcm-contract-stat-test.js` (planner), `node tools/tcm-contracts-test.js` (dashboard contract list/edit against the same journal fields).
- **Manual:** Create or edit a contract, set a preferred stat, Sync Now, and confirm the other device sees it.

### Multi-Co

- **What:** Extra company API keys, compare, history, and EE performance across companies the director manages.
- **Reach:** Panel → Multi-Co → API Keys / Compare / History / EE Performance.
- **Automated:** None beyond boot.
- **Manual:** Add a second company key, Refresh All, and confirm Compare fills in.

### Settings

- **What:** API key, rate limit (10–100, default 60), dashboard URL, page restriction, director stock holdings, Discord webhooks, GitHub Gist token and id, Sync Now, local snapshots, import/export. Google Sheets controls are not present.
- **Reach:** Gear button on the panel.
- **Automated:** `node tools/tcm-dashboard-link-test.js` (https dashboard URL, secrets stripped). `node tools/tcm-usage-test.js` asserts Sheets symbols and `script.google.com` are absent. `node tools/tcm-sync-harness.js` covers gist journal merge.
- **Manual:** Save a gist token with gist scope only. Confirm the token is not shown in the page URL.

### Dashboard button

- **What:** Header button opens the web dashboard in a new tab. Default `https://morrakiu.github.io/torn-company-manager/dashboard/`. https only. API key and token never enter the address. The button does not call Torn.
- **Reach:** Panel header, grid icon.
- **Automated:** `node tools/tcm-dashboard-link-test.js`.
- **Manual:** Click the button; the opened URL has no query secrets.

### Company-page training bar

These controls sit on `companies.php`, not inside a panel tab. Each press does at most one Torn request.

- **Quick Train:** Pick employee, stat, and position. One press changes the dropdown or sends one train. Restore Position is a separate press and does not submit Update by itself.
- **Train Next / Stat Rotation:** Same one-press rule. Cancel does not restore by itself.
- **Contracts mode:** Choose Contracts. The step button names the single next action (move, submit move, one train, or restore). Changing mode does not move or train anyone.
- **Withdrawal / deposit presets and the price tool:** Fill the amount or price. They do not press Torn's Withdraw, Deposit, or Submit.
- **Automated:** `node tools/tcm-company-clicks-test.js`, `node tools/tcm-contract-start-dom-test.js`.
- **Manual:** On a real company page, each labeled press does only that action. Spam, a missing confirmation, and reload must not continue. Do not run steps on two devices at once.

### Gist sync (script)

- **What:** Private gist, one journal `tcm-j-<deviceId>.json` per device, plus lifetime `tcm-life-<device>.json`. Lamport order, not the wall clock. Conflicts listed in Settings. API keys are not written to the gist.
- **Reach:** Settings → GitHub Gist → Sync Now. Also runs after local edits when configured.
- **Automated:** `node tools/tcm-sync-harness.js` (in-memory two-device gist, no GitHub). `node tools/tcm-dashboard-test.js` (journal fold matches the dashboard library).
- **Manual:** Two devices, different settings, both stick. Same setting edited offline on both, then Settings lists the conflict. Clock skew must not let an earlier edit win after the other device has synced.

### Script API usage publish

- **What:** Each script device writes `tcm-usage-<deviceId>.json` with calls in the last minute, today's total, and the current long task. The dashboard header reads those files. Dashboard Torn calls are not counted.
- **Reach:** Happens while the script runs. Visible on the dashboard header meter.
- **Automated:** `node tools/tcm-usage-test.js`.
- **Manual:** With the dashboard open, start a script refresh and watch the meter and task name update within about half a minute.

## Web dashboard

Static page in `dashboard/`. No server. Open `dashboard/index.html` locally or `https://morrakiu.github.io/torn-company-manager/dashboard/`. Hash views: `#overview`, `#employees`, `#funds`, `#contracts`, `#trains`, `#lifetime`, `#sync`, `#settings`. The page never trains, moves, or otherwise acts on `www.torn.com`.

### Overview, Employees, Funds

- **What:** Company name, rating, trains left, employee count, lifetime train count; roster with MAN/INT/END and effectiveness; funds, value, and stock when the key can read them.
- **Reach:** Dashboard nav.
- **Automated:** `node tools/tcm-dashboard-browser-test.js` loads company data through the stubbed Torn API.
- **Manual:** Save a company-capable key in Settings → Load company. Overview fills in. Stock appears only when the key can read it.

### Contracts

- **What:** Same training contracts as the script journal. List, filter, edit, renew, end, delete, preferred stat, payments. Saving writes gist fields. It does not train or change a Torn position. A train the script logs shows on the next gist check.
- **Reach:** Dashboard → contracts.
- **Automated:** `node tools/tcm-contracts-test.js`.
- **Manual:** Edit a preferred stat on the dashboard, Sync, and confirm the script sees it after Sync Now.

### Trains and Lifetime

- **What:** Trains lists stored lifetime rows by player. Lifetime pulls Torn log 6263, charts months, and filters by player, stat, date, and director. Director on a row is the key owner unless the log names one.
- **Reach:** Dashboard → trains / lifetime. Pull lifetime log needs user → log (or Full Access).
- **Automated:** `node tools/tcm-dashboard-test.js`, `node tools/tcm-speed-test.js`, `node tools/tcm-cache-test.js`, `node tools/tcm-dashboard-browser-test.js`.
- **Manual:** Pull the lifetime log with a log-capable key. Confirm counts and that a company-only key still loads overview.

### Sync

- **What:** Sync gist, list gist history, re-verify log ranges, local cache export/import/clear, conflict table. Empty cache does not delete gist fields. Clear cache asks first.
- **Reach:** Dashboard → sync.
- **Automated:** `node tools/tcm-autosync-test.js`, `node tools/tcm-cache-test.js`, `node tools/tcm-speed-test.js`, `node tools/tcm-dashboard-browser-test.js`.
- **Manual:** Sync the same gist id the script uses. List gist history, preview a revision, restore only if a count is still wrong after a current-version sync.

### Settings and auto-sync

- **What:** Torn key, GitHub token, and gist id stored in this browser. Auto-sync while the tab is visible (open, focus, online, interval 1/3/5/10 minutes). API calls/min is the same `apiRateLimit` the script syncs. Catch-up uses that rate; verification uses 25%.
- **Reach:** Dashboard → settings. Status pill: Syncing, Synced, Offline, or Sync error.
- **Automated:** `node tools/tcm-autosync-test.js`, `node tools/tcm-speed-test.js`.
- **Manual:** Turn auto-sync off and on. Confirm a hidden tab waits.

### Header meter, version, install

- **What:** Header shows script calls in the last 60 seconds against Torn's 100/minute cap, plus the script's current task. Version pill matches `dashboard/version.json`. The page can be installed; the service worker caches the app shell on this device. A newer published shell reloads once, and waits if a save or sync is in progress.
- **Reach:** Dashboard header. Browser install prompt where supported.
- **Automated:** `node tools/tcm-usage-test.js`, `node tools/tcm-update-test.js`, `node tools/tcm-const-assign-test.js`.
- **Manual:** After a Pages deploy, an open dashboard tab offers reload or reloads once.

## Out of scope for the dashboard

Discord posting, benchmark crawls, price experiments, Quick Train, Train Next, Stat Rotation, contract step clicks, withdrawal presets, and page highlights stay in the userscript.

## Release files

- Userscript source: `Torn_Company_Manager.user.js`
- Minified copy: `Torn_Company_Manager.min.user.js` (rebuild with `node tools/build-min-userscript.js`)
- Dashboard version: `dashboard/version.json`
- Install notes: `INSTALL.md`, `README.md`, `UPLOAD_SCRIPT.md`
