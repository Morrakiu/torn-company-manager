# Publishing TCM

The release branch is `Morrakiu-TCM-Beta`. Install and auto-update use:

https://raw.githubusercontent.com/Morrakiu/torn-company-manager/Morrakiu-TCM-Beta/Torn_Company_Manager.user.js

Current release: **11.2.9-beta**. The dashboard Contracts tab lists, edits, renews, ends, and deletes the same training contracts the script stores in the gist. The floating panel header has a Dashboard button that opens the web dashboard in a new tab. The address is https only and never includes the API key. The dashboard syncs on its own while it is visible and keeps every result in this browser. Catch-up uses the script's API rate (default 60/minute) and verification uses 25% of that rate. 11.2.0's dashboard could delete any gist field it had not loaded, including contract employee, price, and preferred stat. 11.2.1 stopped new deletes and restored train rows only. 11.2.3 restores every other field deleted by a device that never wrote it, after a gist backup, including on a device that already synced once on 11.2.1. 11.2.4 adds the director who owned each train log, cached player names, a lifetime count that survives the 365-row screen cap, and a browser cache that does not delete gist data. Update every device before syncing again. Lifetime files stay separate from the schema 2 journal. Contract steps stay one press each. The API key stays on the device. The userscript and `Torn_Company_Manager.min.user.js` are both committed. Rebuild the minified file with `node tools/build-min-userscript.js` after changing the source (requires `terser`).

There is no active Alpha branch. Historical backups, including `Morrakiu-TCM-Alpha-backup-1031` and `Morrakiu-TCM-Beta-backup-1105`, are not release channels.
