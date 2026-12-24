# TCM

Tampermonkey and Torn PDA userscript for company directors on [Torn](https://www.torn.com).

**Version:** 11.2.14-beta  
**Author:** Morrakiu  
**Install / updates:** [Torn_Company_Manager.user.js](./Torn_Company_Manager.user.js) on branch `Morrakiu-TCM-Beta`

https://raw.githubusercontent.com/Morrakiu/torn-company-manager/Morrakiu-TCM-Beta/Torn_Company_Manager.user.js

The script name is `TCM`. There is no active Alpha release.

## What it does

Decision support only. It does not train, restock, or message for you.

- Company, finance, stock, and employee effectiveness from the Torn API
- Training log import from `/v2/user/log` type 6263, promotion and rotation planning
- Optional Discord reports
- Private GitHub Gist sync between your own browsers and Torn PDA

## API key

Use a Torn API key that can read your company. Training history also needs user log access (a full-access key, or a custom key that includes user → log). A key that is too limited still shows company data and a warning for the training log.

The key stays in this device's script storage. It is not written to the gist.

## Gist sync

Sync is a private gist with one journal file per device, `tcm-j-<deviceId>.json`, plus a one-time baseline file `tcm-b-<deviceId>.json`.

GitHub's update-gist documentation says files you do not mention in a PATCH stay unchanged. The documented success codes are 200, 404, and 422. `If-Match` / HTTP 412 is not documented for that endpoint, and conditional headers on other GitHub PATCH routes have applied the write even when they returned 412. TCM does not send `If-Match`.

Each device appends its own operations and PATCHes only its own files. A Lamport counter plus the list of other journals already seen decides order. The wall clock does not. Merge is a pure function of those files:

- Different fields (two settings, a contract note and a payment, a queue and a pointer) both stay.
- A later edit that has already seen the other device's journal wins.
- Two edits to the same field that have not seen each other both remain listed under Settings. One value is kept so every device converges: higher Lamport counter, then device id. The other value stays in that list until you dismiss it.
- Deletes of an excluded employee, a payment, a join or reset date, or a settings field are operations. They are not capped at 400 and are not unioned back in.
- The calendar day in `lastLogPostDateTCT` keeps the later date.
- Restoring a local snapshot writes new operations after every journal this device has already read, so the restore beats that snapshot of history.

Before the first schema-2 sync, TCM stores `gist_schema_backup_v2` on this device only.

### What this does not guarantee

A gist PATCH is not an atomic commit across devices. TCM reads the gist after its own write and sends the local journal again until a later read contains those bytes. If a racing update drops another device's journal file, TCM puts that file back only when it still has the exact bytes from the read taken before the write. The owner rewrites its journal from local storage on its next sync.

That converges while each device eventually completes a write that is still present on a following read. It does not eliminate a lost update if a device dies after a write that no peer cached and that the server did not keep. Torn PDA is not disabled when response headers are missing; headers are not part of the merge.

### Mixed versions

10.13 and earlier write a single `tcm-data.json` and will not read journals. 11.0.0 imports that file once as a baseline, then ignores later overwrites of it. An old install can still replace `tcm-data.json` without touching journals, so those edits never reach upgraded devices.

Upgrade every device to 11.0.0 before changing data on more than one of them. Open each device once online after the update so it can write its journal. After that, edit as usual.

### JSONBin

JSONBin is not a sync path. If this device still has a bin id and master key from an older install, the first online launch copies records that are not already local, then deletes those keys. A failed copy keeps the keys and retries next launch. Keys are not shown in the page.

### Token

Create a GitHub token with only the gist scope (classic) or fine-grained Gists read/write. Put the same gist id on each device. The token is stored only on that device.

## Contract position training

On a training contract you can set a preferred stat: MAN, INT, or END. Leave it blank and that employee is never moved.

On the company page, choose **Contracts**. Changing the mode does not move or train anyone. The step button then names the single next action, for example **Move JT100 to Guard**, **Submit move for JT100**, **Train JT100 (1/2)**, or **Restore JT100 to Cleaner**. Each press does at most that one action. Finishing it only changes the label. It does not click Torn again. Presses while a click is still waiting are ignored and are not queued.

11.1.0 ran every remaining step by itself after one press. Do not use that build for company training. 11.1.2 keeps the same manual contract steps. A saved 11.1.0 run is not resumed: if someone was away from the saved position, the button offers only the restore press; otherwise that old run is cleared and nothing is sent.

The position with the highest training gain for the preferred stat is chosen, including a secondary gain. Requirements are not used. Equal gains stay on the current position when it is one of the ties. The dropdown value is saved before a move. If the employee is already there, that press does not move them and does not train them. A contract with no stat is trained in place, still one train per press.

A train counts only when Torn shows a new confirmation that is not an error. The previous success text does not count as a new train. If the result is missing or unclear, the train is not counted and the button will not send it again; check Torn's train counter and that employee. If no position has a numeric gain, the status says so and nothing is moved. Cancel, a failed step, or a reload never moves or trains by itself. If someone is away from the saved position, the button offers the restore press, and Quick Train, Train Next, and Stat Rotation will not move or train until that restore is finished. Do not run the steps on two devices at once. The preferred stat syncs with the contract. The in-progress step does not.

Quick Train, Train Next, and Stat Rotation use the same rule: one press changes the dropdown, the next press submits that update, and a train is its own press. Cancel does not restore by itself. Withdrawal and deposit presets fill the amount and do not press Torn's button. The price tool fills the price and does not press Submit.

The API key stays on this device. It is not written to the gist. Torn PDA's page storage can be cleared when the app restarts; 11.1.3 also keeps the key in PDA's own script storage when that store exists, and it accepts a plain key, a base64 key, and GMforPDA's `GMV2_` wrapper. A value that cannot be read is left in place. Only Torn's code 2 is reported as a rejected key, and that still does not delete it.

Torn's scripting rule, on the rules page and in bogie's 26 January 2026 clarification, says a non-API request must be directly and manually initiated by the user, on a page the player has loaded and is actively viewing. These company buttons are built so one press makes at most one such request. That is not a staff review and not a statement that the live game will behave exactly as the local tests do. The weekly target buttons inside the TCM panel still save local planning data; they do not send a company train or position update.

## Web dashboard

`dashboard/` is a static page. It has no server. The Torn API key and GitHub token stay in the browser and are sent only to `api.torn.com`, `api.github.com`, and, for a truncated gist file, `gist.githubusercontent.com`. The page never calls `www.torn.com` for trains, position changes, or other company actions. Those stay in the userscript, one press at a time. The dashboard links to the company page instead.

Open `dashboard/index.html` locally, or use the published page. GitHub Pages for this repository deploys branch `Morrakiu-TCM-Beta` from `/ (root)`, so the page is `https://morrakiu.github.io/torn-company-manager/dashboard/`. The floating panel's Dashboard button opens that address. Settings can replace it with another https URL. The button does not call Torn and does not put the API key or token in the address.

Use the same private gist id as the script. The dashboard is its own device (`tcm-j-<id>.json`) and uses the same schema 2 journal, Lamport order, and conflict list. Lifetime trains are not stuffed into that journal. They are stored in `tcm-life-<device>.json`, split into `tcm-life-<device>-pN.json` after 1,800 rows. Older script versions do not read or delete those files. 11.2.0 reads them, merges by log id, and adds trains it has already imported. The lifetime file does not change the train count in the journal. 11.2.0's first gist sync could, because it treated every journal field this browser had not loaded as a delete. That removed train rows and also contract fields such as the employee, price, preferred stat, and totals, while a payment path that was still present kept the card on screen with the name missing. 11.2.1 stopped new deletes and put train rows back. It does not repair contract fields, and that repair is not marked done. 11.2.3 puts back every other field too, including contracts, settings, and rotation, when the deleting device never wrote that field. A device that already synced on 11.2.1 still does this on the next open. The open tab refreshes after the restore. On sync, the script or the dashboard writes a `tcm-backup-` file first, then appends those restores. A delete by the device that wrote the field is kept. A missing contract name is shown as the employee name, the employee id, or `Contract` plus the id. It is never the word "undefined".

11.2.4 keeps a director on each lifetime row: the owner of the API key whose user log contained that train, unless the log itself names a director. A later director is not written onto older rows. Player names are cached in `tcm-names-<device>.json`, which older builds ignore. The script's on-screen train list still drops past 365 rows per employee, but those rows stay in the lifetime file and are not deleted from the gist. The count uses the full deduped history. Log catch-up uses the same calls-per-minute setting as the userscript (`apiRateLimit` in the synced settings, default 60, clamped from 10 to 100). Verification of older ranges runs at exactly 25% of that number, so both change together. A Torn code 5 slows the dashboard to the verification pace immediately. Verified ranges are not fetched again unless you press Re-verify. A second fetch that matches the stored log ids marks the range verified. A mismatch is merged by log id, never deleted, and listed as a discrepancy. Verified ranges for the same key owner are also stored in `tcm-verify-<device>.json`, which older builds ignore. A different key owner does not mark this browser's log verified, because log 6263 is that user's own log.

The dashboard syncs on its own while the tab is visible: on open, when it regains focus, when the browser comes back online, and every few minutes. A hidden tab waits. If several tabs are open, one of them syncs and the others refresh from the local cache. Local edits are pushed to the gist after a short pause. Torn requests stay under 40 a minute, back off on code 5, and never go to www.torn.com. The status pill shows Syncing, Synced, Offline, or Sync error. Sync now still runs immediately. Settings can turn auto-sync off or pick 1, 3, 5, or 10 minutes. The page can be installed, and a service worker stores the app shell on this device only.

The header bar is the userscript's Torn API usage, not the dashboard's. It shows script calls in the last 60 seconds against Torn's 100/minute account cap, plus today's script total. Each script device writes `tcm-usage-<deviceId>.json`. The dashboard adds those files together, because the 100/minute cap is shared. Dashboard Torn calls are omitted. While a long script job is running, the same bar names that task: refreshing company data, rebuilding training history, syncing the gist, fetching the benchmark, loading tax collections, fetching ranking, or refreshing proxy companies. A task older than 90 seconds is hidden. The script does not write the gist on every API call. It publishes the usage file at most about every 15 seconds while calls continue, and sooner when a task starts or ends. A visible dashboard checks the gist about every 15 seconds, so a new count or task usually appears within about half a minute. Older script builds still write usage without a task field; the bar then shows the count only.

The dashboard stores Torn logs, company snapshots, names, the folded journal, and lifetime rows in this browser's IndexedDB. Opening the page shows that cache with no network request. The next log pull starts at the newest cached time, overlaps one day, skips duplicate log ids, and backfills gaps left by an interrupted pull. If the gist's latest revision is unchanged, the file bodies are not downloaded again. Export and import stay on this device. Clear cache asks first and does not change the gist. An empty cache does not delete gist fields.

If a count or a contract is still wrong after 11.2.3 has synced, open the dashboard Sync page and choose List gist history. Preview shows the deduped train count in that revision. Restore writes another backup, then copies that revision's journal files forward. It does not delete gist files. You can also open `https://gist.github.com/<gist id>/revisions` while signed into GitHub and read an older copy there. Do not sync from 11.2.0 after you restore.

The lifetime pull walks Torn API v2 `user/log?log=6263` from the present back to the oldest page Torn returns, follows the same nanostamp cursor as the script, waits on code 5, and skips duplicate log ids. The key must include **user → log** (or Full Access). A company-only key can still load the overview.

The dashboard shows company overview, employees and working stats, funds and stock when the key can read them, contracts and preferred stat (written back through the journal), training totals, the lifetime chart and filters, gist sync status, script API usage, and conflicts. Contract cards still show the current days-left estimate, and an end date can still be set where that applies. It does not post to Discord, crawl the benchmark, or run price experiments. Those remain in the script because they are not part of the shared journal or they are page actions.

Google Sheets export is gone. Old gist fields under `goog/` and a leftover local `google_sync_cfg` are ignored by the export path and do not stop sync. The journal still folds those leftover fields so an older install does not break, and a new install does not delete them. Restoring an old backup skips `google_sync_cfg` and `train_sheet_sort`.

## Tests

From a checkout, with Node, `jsdom`, and `terser`:

```bash
node --check Torn_Company_Manager.user.js
node tools/tcm-log-page-test.js
node tools/tcm-boot-check.js
node tools/tcm-sync-harness.js
node tools/tcm-contract-stat-test.js
node tools/tcm-contract-start-dom-test.js
node tools/tcm-company-clicks-test.js
node tools/tcm-api-key-test.js
node tools/tcm-dashboard-test.js
node tools/tcm-cache-test.js
node tools/tcm-autosync-test.js
node tools/tcm-speed-test.js
node tools/tcm-dashboard-link-test.js
node tools/tcm-const-assign-test.js
node tools/tcm-contracts-test.js
node tools/tcm-usage-test.js
node tools/tcm-update-test.js
node tools/tcm-dashboard-browser-test.js
node tools/build-min-userscript.js
```

The sync harness is an in-memory two-device gist. It does not call GitHub and does not use a real account.

## Manual checks after install

1. Update from the Beta raw URL in Tampermonkey and in Torn PDA. The panel should open on `companies.php`.
2. Refresh with a key that can read user logs, then with a key that cannot, and confirm the training-log warning.
3. On two devices, change different settings and confirm both stick. Change the same setting on both while offline, sync, and confirm Settings lists the conflict.
4. Remove someone from rotation exclude, delete a contract payment, and confirm the other device does not put them back.
5. During a company switch, Sync Now should say it is waiting, not upload an empty training log.
6. Turn the device clock far ahead, edit on the other device after it has synced, and confirm the later edit still wins.
7. Set a contract to MAN. On the company page select Contracts and read the step button. Each press should do only the labeled action: move, submit that move, one train, or restore. After the restore is submitted, the next contract's train or move waits for another press. Spam, a missing confirmation, and reload must not continue. Quick Train, Train Next, and Stat Rotation should also wait for a separate press before Update or the next train. A withdrawal preset should fill the amount and leave Torn's Withdraw button for you. These checks need a real Torn company page; the automated tests use a stand-in DOM, not Torn PDA and not a live account.
8. Open the dashboard, save a key that can read user logs, pull the lifetime log, and sync the same gist the script uses. Confirm a preferred-stat edit shows up in the script after Sync Now, and that the dashboard never trains or moves anyone.

## License

Personal use. Follow Torn's API and scripting rules.
