# Publication checklist — AB Lab

## Current state (2026-12-22)

- Public GitHub repository: <https://github.com/sunpole/opencode-ab-lab> (`main`, MIT License).
- Releases/tags: `v0.1.0` (first public release) and `v0.1.1` (single-source versioning and npm publication).
- npm package: [`opencode-ab-lab@0.1.1`](https://www.npmjs.com/package/opencode-ab-lab) (public, `latest`; `0.1.1` is the first npm release, installed and verified in a clean isolated profile: `u-ab-lab 0.1.1`).
- Install with an `opencode` CLI 2.6.6+: `opencode plugin add opencode-ab-lab@0.1.1` (npm) or `opencode plugin add github:sunpole/opencode-ab-lab` (GitHub; pin `#v0.1.1`).
- Local install scripts: `scripts/install.ps1` (Windows) and `scripts/install.sh` (macOS/Linux) copy the whole package to `~/.config/opencode/plugins/opencode-ab-lab` (`%USERPROFILE%\.config\opencode\plugins\opencode-ab-lab` on Windows); verified on a temporary `XDG_CONFIG_HOME`.
- Plugin id in OpenCode: `u-ab-lab` (`opencode plugin list`).
- Verified: `npm test` 20/20 (+ version check), `npm pack --dry-run` (10 files, no internal notes), GitHub install (`github:sunpole/opencode-ab-lab#v0.1.1`) and npm install (`opencode-ab-lab@0.1.1`) in clean isolated profiles via CLI 2.6.6, install scripts on a temporary `XDG_CONFIG_HOME`.

## Version source of truth

`package.json` `version` is the single source of truth. `scripts/sync-version.mjs`:

- `npm run version:sync` — validates the top `CHANGELOG.md` section and writes the version to `src/core.mjs` (`export const VERSION = "..."`), the local `VERSION.txt` (if present) and the version references in `README.md` (`opencode-ab-lab@X.Y.Z`, `#vX.Y.Z`, status lines);
- `npm run version:check` — read-only check; runs first in `npm test` and in `prepublishOnly`, so `npm publish` is blocked if `package.json`, `src/core.mjs`, `CHANGELOG.md`, and `README.md` disagree.

Release tags must be `v<version>` and match `package.json` (`version`).

## Notes on npm publishing

- Publishing requires 2FA / one-time password confirmation in the browser; the account owner runs `npm publish --access public` interactively.
- For a brand-new package name npm may briefly show a `0.0.0-stage` placeholder ("Temporary package placeholder for staged publishing") while the real version is being processed. Wait for `npm view opencode-ab-lab version` to return the real version; do not unpublish the placeholder.
- The README inside an already published version cannot be changed without publishing a new version; `0.1.1` is the first npm release and already contains the current README.

## Open checks (still relevant for validation claims)

- [ ] Real A/B validation: run at least one full arm switch A↔B with a real optimization plugin (for example context pruning or shell-output filtering), ≥ 3 tasks per arm, and attach an anonymized `report.md`; record whether the tested plugin was actually active in arm B and absent in arm A.
- [ ] Exercise `/ab-status` and `/ab-report` interactively in the OpenCode TUI.
- [ ] Confirm compatibility with the then-current OpenCode release and server plugin API on each release.

## Release steps

1. Add a `## X.Y.Z — YYYY-MM-DD` section at the top of `CHANGELOG.md`.
2. Bump `version` in `package.json` (`npm version X.Y.Z --no-git-tag-version`).
3. Run `npm run version:sync`.
4. Run `npm test` and `npm pack --dry-run`.
5. Commit, push `main`, create an annotated tag `vX.Y.Z`, push the tag, and create a GitHub Release with `-R sunpole/opencode-ab-lab --verify-tag` (`gh release create ... -F notes.md`).
6. From a 2FA-authenticated terminal in the repository folder: `npm publish --access public` (`prepublishOnly` runs `npm test`).
7. Verify `npm view opencode-ab-lab version`, `npm dist-tag ls opencode-ab-lab`, and install the exact version in a clean OpenCode profile (`opencode plugin add opencode-ab-lab@X.Y.Z`; `opencode plugin list` should show `u-ab-lab`).
8. Update the "Current state" section of this file.
