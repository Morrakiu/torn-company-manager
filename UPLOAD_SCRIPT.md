# Publishing TCM

The release branch is `Morrakiu-TCM-Beta`. Install and auto-update use:

https://raw.githubusercontent.com/Morrakiu/torn-company-manager/Morrakiu-TCM-Beta/Torn_Company_Manager.user.js

Current release: **11.1.3-beta**. 11.1.3 keeps a saved Torn API key across a PDA restart and does not call a key wrong when Torn is unreachable, rate-limited, or the selection is not allowed. Contract steps stay one press each. The gist journal format is still schema 2. The API key stays on the device. The userscript and `Torn_Company_Manager.min.user.js` are both committed. Rebuild the minified file with `node tools/build-min-userscript.js` after changing the source (requires `terser`).

There is no active Alpha branch. Historical backups, including `Morrakiu-TCM-Alpha-backup-1031` and `Morrakiu-TCM-Beta-backup-1105`, are not release channels.
