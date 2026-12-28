# TCM agent notes

Torn Company Manager is a Tampermonkey / Torn PDA userscript plus a static web dashboard. Decision support only. Read this file before changing code, then run `npm install && node tools/tcm-check.js` and verify against `FEATURE_MAP.md`.

## Hard invariants

- **Release branch.** Commit directly to `Morrakiu-TCM-Beta`. Do not open a pull request, do not force-push, and do not recreate `Morrakiu-TCM-Alpha`. There is no active Alpha release.
- **Torn TOS manual-step rule.** Every gameplay action on Torn (train, position change, Update, withdraw, deposit, price submit) requires a fresh manual click. One press does at most one such request. Never auto-chain Quick Train, Train Next, Stat Rotation, or contract steps. Finishing a step only changes the button label.
- **Credential hygiene.** Torn API keys and GitHub Gist tokens stay on the local device. Never write them to the gist, logs, or URLs. The dashboard button must not put secrets in the address.
- **Google Sheets is gone.** Do not restore Sheets export, `script.google.com`, `GoogleSync`, or `syncSheets`. Leftover gist fields under `goog/` and a local `google_sync_cfg` may still fold so older installs do not break. New installs must not write those fields.

## Required check

Before every commit, on a clean checkout:

```bash
npm install && node tools/tcm-check.js
```

`npm install` installs the root `devDependencies` (`jsdom`, `fake-indexeddb`, `terser`, `acorn`) that the scripts in `tools/` import. `node tools/tcm-check.js` then runs every automated test in `tools/` plus the static guardrails. A non-zero exit means do not commit. Use `FEATURE_MAP.md` to see which feature a failure belongs to and which live checks still need a real Torn account or Gist.

## Poteto Pyramid

When a mistake repeats or a bad pattern shows up, escalate in this order. Stop at the first level that makes the mistake hard to write again.

1. **Architecture / API design.** Make the illegal state unrepresentable. Example: dashboard Torn calls go through `dashboard/lib/torn.js`, which rejects any host other than `api.torn.com`.
2. **Deterministic static check or test in `tools/`.** The error message must name the root cause and what to do instead. Remove existing copies of the bad pattern in the same change.
3. **Runtime verification against `FEATURE_MAP.md`.** Provide concrete proof: passing `npm install && node tools/tcm-check.js`, plus DOM or screenshot proof for UI changes. Live Torn / Gist checks stay listed as manual.
4. **Prose rules** in this file or `FEATURE_MAP.md`, last resort only.

Excuse comments that justify a workaround are discouraged. Fix the root cause.

## What not to change in a docs-only or guardrail commit

Do not alter Torn TOS click handling, bump the userscript or dashboard version, or bulk-strip comments from `Torn_Company_Manager.user.js` unless that is the actual task.
