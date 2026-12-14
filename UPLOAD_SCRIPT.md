# Publishing TCM

The release branch is `Morrakiu-TCM-Beta`. Install and auto-update use:

https://raw.githubusercontent.com/Morrakiu/torn-company-manager/Morrakiu-TCM-Beta/Torn_Company_Manager.user.js

Current release: **11.2.1-beta**. 11.2.0's dashboard could delete gist train rows on sync. 11.2.1 stops that and can put those rows back. Update every device before syncing again. Lifetime files stay separate from the schema 2 journal. Contract steps stay one press each. The API key stays on the device. The userscript and `Torn_Company_Manager.min.user.js` are both committed. Rebuild the minified file with `node tools/build-min-userscript.js` after changing the source (requires `terser`).

There is no active Alpha branch. Historical backups, including `Morrakiu-TCM-Alpha-backup-1031` and `Morrakiu-TCM-Beta-backup-1105`, are not release channels.
