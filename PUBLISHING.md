# Publication checklist — AB Lab

## Current state (2026-12-24)

- Public GitHub repository: <https://github.com/sunpole/opencode-ab-lab> (`main`, MIT License).
- Version `0.4.0` (commit `d5e7dfe` + follow-up `1101834`, tag `v0.4.0`): schedule/time switching (`switchEveryMinutes`), live parallel warning, profiles/history, tool breakdown read/write/shell with bytes/duration, tariff cost estimate, paired tasks by prompt hash, p95/95% CI, 20 MB event-log rotation with archives, diagnostics and `execute.before` input bytes; 66/66 tests PASS. GitHub `main` fast-forwarded to `1101834`, annotated tag/release `v0.4.0` published 2026-12-24. npm `opencode-ab-lab@0.4.0` published 2026-12-23 (registry time 15:12:05Z), `latest` = 0.4.0; npm tarball 0.4.0 matches HEAD by key files (`src/index.ts`, `src/core.mjs`, `gui/init.js`, `package.json`).
- Releases/tags: `v0.1.0`, `v0.1.1` (single-source versioning and first npm release), `v0.2.0` (GUI panel for OpenCode Desktop + hardened measurement core), `v0.2.1`, `v0.2.2` (GUI RPC-envelope and `textAlign` fixes), `v0.3.0` (CLI `ab-lab`, MCP server `ab-lab-mcp`, `docs/API.md`), `v0.3.1`, `v0.3.2` (tags only, not published to npm: project isolation fix, report header, CLI labels, GUI padding `pad` instead of `p`), `v0.3.3` (published to npm: full GUI design audit, observe-only info box, contextual action feedback, stale footer removed, truncation, progress warning, report delta «—» for one empty arm), `v0.3.4` (tabs Overview / Result / Settings, compact Summary, empty-arm «—», canonical `bin` paths), `v0.3.5` (`.bak` state recovery, GUI project-switch race, event-subscription race CASE-0027, first session after location reload), `v0.4.0` (current, published to npm: schedule/profiles/tool breakdown/cost estimate, 20 MB event-log rotation, `execute.before` input bytes; live smoke test documented in `docs/LAB_TEST.md`).
- npm package: [`opencode-ab-lab@0.4.0`](https://www.npmjs.com/package/opencode-ab-lab) (public, `latest` = 0.4.0; published 2026-12-23). Global CLI updated: `npm install -g opencode-ab-lab@0.4.0` → `ab-lab 0.4.0`; npm plugin entry `opencode-ab-lab@0.4.0` added to the global `opencode.jsonc` (the old local path entry was removed; OpenCode reload/GUI acceptance is still pending — `opencode plugin list` may keep a cached local row until reload).
- Version `0.3.5` (commit `bd0fb40`) was published on 2026-12-22: audit `gpt_004` fixes (state `.bak` backup/restore; safe fallback write check; GUI project-switch race; subscription race CASE-0027), 59/59 tests, installed in the maintainer's OpenCode 2.6.6 profile and reloaded; live lab smoke test A=1/B=1 with `opencode-dcp@2.0.6` recorded in `docs/LAB_TEST.md` (full multi-task A/B and complete visual Desktop check pending).
- CLI and MCP: `npm install -g opencode-ab-lab@0.4.0` → `ab-lab` and `ab-lab-mcp` on PATH (verified `ab-lab --version` = 0.4.0); MCP server `ab-lab` in global `opencode.jsonc` now points to the global npm package (`C:/Users/akits/AppData/Roaming/npm/node_modules/opencode-ab-lab/bin/ab-lab-mcp.mjs`); live reload of MCP after the switch is pending.
- Install with an `opencode` CLI 2.6.6+: `opencode plugin add opencode-ab-lab@0.4.0` (npm) or `opencode plugin add github:sunpole/opencode-ab-lab#v0.4.0` (GitHub). CLI/MCP: `npm install -g opencode-ab-lab@0.4.0` → `ab-lab ...`, `ab-lab mcp-config`.
- Local install scripts: `scripts/install.ps1` (Windows) and `scripts/install.sh` (macOS/Linux) copy the whole package (including `gui/`, `bin/`, `docs/`) to `~/.config/opencode/plugins/opencode-ab-lab` (`%USERPROFILE%\.config\opencode\plugins\opencode-ab-lab` on Windows).
- Plugin id in OpenCode: `u-ab-lab` (`opencode plugin list`); GUI plugin id: `ab-lab` (contract `1.22`, capability `server-rpc`); RPC id: `u-ab-lab` (`RPC_VERSION = 1`); CLI bins: `ab-lab`, `ab-lab-mcp`.
- Verification record for 0.3.4: [docs/VERIFICATION.md](docs/VERIFICATION.md) (what was checked automatically, mock UI render, live checks of 0.3.0 and 0.3.3 reload, the cross-project event leak found in 0.3.0, the GUI padding/design audit and misleading −100% delta found from the Desktop screenshot, the 0.3.4 tab redesign, fixes, what remains manual, how to repeat).
- Verified for 0.3.4: `npm test` 53/53 (+ version check; GUI guards for tabs/`statCol`/`armValue`/`feedback("quick"|"rating"|"settings"|"diag")`/`pad`, project isolation, “—” delta on one empty arm; canonical `bin` paths); `npm pack --dry-run` (25 files, 101 032 B); mocked UI-host render pass (Overview/Result/Settings × observe-only 28/0, configured 3/3, offline; no null children/errors); npm publish + global install + profile update + `POST /api/location/reload` (`u-ab-lab 0.3.4`, features active); CLI `ab-lab --version` / `status` → 0.3.4; MCP direct stdio `initialize` → `ab-lab-mcp 0.3.4`, 10 tools, live calls; live project isolation on the multi-project profile: new headless session `ses_d630...` in `ab-iso-check-034` was recorded only in `ab-iso-check-034-3f06fa2c7e`, 0 new events in other project data folders. Still manual: visual confirmation of the new tabs/Summary in Desktop and the real A/B trial in `ab-trial-v2`. Mutation commands live on the real profile were not run (mock-tested only); the real A/B trial is still pending in a clean project `F:\SYSTEM_DATA_WIN11\Temp\opencode\ab-trial-v2` — the 0.3.0 trial data was invalidated by the cross-project leak.
- Verified for 0.2.2 (previous release): plugin load from a local path / npm / GitHub in isolated profiles; RPC `status`, `report`, `saveConfig`, `pause`, `stopExperiment`; real profile updated to `0.2.2`.
- Verified for 0.4.0 (2026-12-23/24): `npm test` 66/66 PASS (including fs-store archive rotation/read, xecute.before input bytes, schedule/profiles/cost); `npm run version:check` OK 0.4.0; npm `latest` 0.4.0 and tarball key files match HEAD; GitHub `main`/tag/release `v0.4.0`; global CLI updated to 0.4.0. Live full multi-task A/B and visual Desktop acceptance of 0.4.0 remain UNKNOWN.
- Verified for 0.3.5 (published 2026-12-22): `npm test` 59/59 PASS (including subscription-race and state `.bak` tests); `node --check src/index.ts`, `gui/init.js`, `src/fs-store.mjs`; `npm run version:check` OK for 0.3.5; `npm pack --dry-run`; live lab smoke test A=1/B=1 in `ab-trial-v2` with same model/prompt: A `activeTested=[]`, B `activeTested=[opencode-dcp]`, both `armCheck=ok`, `parallel=false`, `tasksIncluded=2`; report saved in `docs/LAB_TEST.md`. Live full multi-task A/B and complete visual Desktop check remain pending (UNKNOWN).

## Version source of truth

`package.json` `version` is the single source of truth. `scripts/sync-version.mjs`:

- `npm run version:sync` — validates the top `CHANGELOG.md` section and writes the version to `src/core.mjs` (`export const VERSION = "..."`), `gui/plugin.toml` (`version = "..."`), the local `VERSION.txt` (if present) and the version references in `README.md` (`opencode-ab-lab@X.Y.Z`, `#vX.Y.Z`, status lines);
- `npm run version:check` — read-only check; runs first in `npm test` and in `prepublishOnly`, so `npm publish` is blocked if `package.json`, `src/core.mjs`, `gui/plugin.toml`, `CHANGELOG.md`, and `README.md` disagree.

Release tags must be `v<version>` and match `package.json` (`version`).

## Notes on npm publishing

- Publishing requires 2FA / one-time password confirmation in the browser; the account owner runs `npm publish --access public` interactively.
- For a brand-new package name npm may briefly show a `0.0.0-stage` placeholder ("Temporary package placeholder for staged publishing") while the real version is being processed. Wait for `npm view opencode-ab-lab version` to return the real version; do not unpublish the placeholder.
- The README inside an already published version cannot be changed without publishing a new version; update README/PUBLISHING on `main` and include the corrections in the next release.

## Open checks (still relevant for validation claims)

- [ ] GUI panel in OpenCode Desktop 2.6.6: approve the GUI part (capability `server-rpc`), open the panel from the header indicator, add tested plugins for arm B and save, pause/resume, rate the latest task, copy the report, check the offline/error state.
- [ ] Real A/B validation: a 10-minute trial per arm with a real OpenCode V2 optimization plugin (for example `opencode-dcp@2.0.6`; V1 plugins such as `@tarquinen/opencode-dcp@3.2.2` depend on `@opencode-ai/plugin` and are not loaded by OpenCode V2), ≥ 3 tasks per arm, confirm that the tested plugin is actually active in arm B and absent in arm A and that switching A↔B works at a new root session; attach an anonymized `report.md`. Open `F:\SYSTEM_DATA_WIN11\Temp\opencode\ab-trial-v2` in OpenCode Desktop beforehand so the plugin instance is subscribed to events; the 0.3.0 `ab-trial` data is invalid (cross-project leak) and kept only as evidence.
- [ ] Exercise `/ab-status`, `/ab-report`, `/ab-rate`, `/ab-pause`, `/ab-stop` interactively in the OpenCode TUI.
- [ ] Try the remaining mutating CLI/MCP commands live on a separate test project (`config set`, `pause`/`resume`, `start`/`stop`, `switch-arm`, `rate`); read-only `ab-lab status`, `ab-lab report --json`, `ab-lab config get` and MCP `ab_lab_status`/`ab_lab_config_get`/`ab_lab_report` were verified on the live server (see [docs/VERIFICATION.md](docs/VERIFICATION.md)).
- [ ] Confirm compatibility with the then-current OpenCode Desktop release and server plugin API / GUI contract on each release.

## Release steps

1. Add a `## X.Y.Z — YYYY-MM-DD` section at the top of `CHANGELOG.md`.
2. Bump `version` in `package.json` (`npm version X.Y.Z --no-git-tag-version`).
3. Run `npm run version:sync`.
4. Run `npm test` and `npm pack --dry-run`.
5. Commit, push `main`, create an annotated tag `vX.Y.Z`, push the tag, and create a GitHub Release with `-R sunpole/opencode-ab-lab --verify-tag` (`gh release create ... -F notes.md`).
6. From a 2FA-authenticated terminal in the repository folder: `npm publish --access public` (`prepublishOnly` runs `npm test`).
7. Verify `npm view opencode-ab-lab version`, `npm dist-tag ls opencode-ab-lab`, and install the exact version in a clean OpenCode profile (`opencode plugin add opencode-ab-lab@X.Y.Z`; `opencode plugin list` should show `u-ab-lab`; check that the GUI part loads).
8. Update the "Current state" section of this file.
