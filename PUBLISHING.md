# Publication checklist — AB Lab

## Current state (2026-12-22)

- Public GitHub repository: <https://github.com/sunpole/opencode-ab-lab> (`main`, MIT License).
- Release/tag: `v0.1.0` (first public release; there are no earlier versions).
- GitHub install: `opencode plugin add github:sunpole/opencode-ab-lab` (pin: `#v0.1.0`). Requires OpenCode CLI/Desktop 2.6.6+; verified in an isolated profile with the Desktop-bundled CLI 2.6.6 (`opencode-cli.exe`, separate service port, temporary profile).
- Local install scripts: `scripts/install.ps1` (Windows) and `scripts/install.sh` (macOS/Linux); they copy the whole package to `~/.config/opencode/plugins/opencode-ab-lab` (`%USERPROFILE%\.config\opencode\plugins\opencode-ab-lab` on Windows). Verified on a temporary `XDG_CONFIG_HOME` only; the real user profile was not touched.
- npm package is **not published yet**: the maintainer has no npm login at the moment; publishing happens only after an explicit decision.
- Name check: `opencode-ab-lab` returned HTTP 404 on the npm registry on 2026-12-22 (available then; recheck before publishing).

## Before npm publication

- [ ] Owner decision to publish to npm and an npm login (`npm login`).
- [ ] Real A/B validation: run at least one full arm switch A↔B with a real optimization plugin (for example context pruning or shell-output filtering), ≥ 3 tasks per arm, and attach an anonymized `report.md`; record whether the tested plugin was actually active in arm B and absent in arm A.
- [ ] Exercise `/ab-status` and `/ab-report` interactively in the OpenCode TUI.
- [ ] Run `npm test` and review `npm pack --dry-run` output (src, examples, README, CHANGELOG, LICENSE, CREDITS, CONTRIBUTING; no internal notes, no test data).
- [x] Select a license and confirm the maintainer/author details (MIT; Anton Mahomedov / sunpole).
- [x] Create the public GitHub repository and add its URL to `package.json` (`https://github.com/sunpole/opencode-ab-lab`).
- [ ] Recheck npm name availability and version immediately before publishing.
- [ ] Confirm compatibility with the then-current OpenCode release and server plugin API (0.1.0 was tested with CLI 2.5.1 against the 2.6.6 server and with the Desktop-bundled CLI 2.6.6 for the GitHub install).

## Release flow

1. Update `package.json` and `CHANGELOG.md` versions together; run `npm test` and `npm pack --dry-run`.
2. Commit and push `main`.
3. Tag the release (annotated `vX.Y.Z`) and create a GitHub Release with notes based on `CHANGELOG.md`. Always pass `-R sunpole/opencode-ab-lab` to `gh release create` / `gh api` so the release cannot land in a different repository.
4. Update the GitHub install instructions (`#vX.Y.Z`) and README status if needed.
5. For npm: `npm login`, then `npm publish --access public`, then verify `npm view opencode-ab-lab version` and test-install that exact version (`opencode plugin add opencode-ab-lab@X.Y.Z`) in a clean OpenCode profile.
