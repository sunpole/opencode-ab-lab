# sunpole OpenCode plugin standard

This repository is one of the OpenCode plugins by **Anton Mahomedov (@sunpole)**. All four repositories use the same presentation, release, install and contribution rules so users get the same experience and contributors can move between projects.

## Plugin suite

| Plugin | What it does | npm | GitHub |
|---|---|---|---|
| **Model Health** | Live AI model health, prices and availability in an OpenCode Desktop side panel | [`opencode-model-health`](https://www.npmjs.com/package/opencode-model-health) | [`sunpole/opencode-model-health`](https://github.com/sunpole/opencode-model-health) |
| **Go Usage Pin** | Pinned OpenCode Go usage limits bar (5-hour, weekly, monthly) with accurate threshold alerts | [`opencode-go-usage-pin`](https://www.npmjs.com/package/opencode-go-usage-pin) | [`sunpole/opencode-go-usage-pin`](https://github.com/sunpole/opencode-go-usage-pin) |
| **AB Lab** | A/B measurement of OpenCode optimization plugins on real projects: local logs, AI-readable report, CLI and MCP | [`opencode-ab-lab`](https://www.npmjs.com/package/opencode-ab-lab) | [`sunpole/opencode-ab-lab`](https://github.com/sunpole/opencode-ab-lab) |
| **Prompt Fixer** | Proofreads Russian prompts before sending: typos, wrong keyboard layout, spacing and punctuation, with a review panel | [`opencode-prompt-fixer`](https://www.npmjs.com/package/opencode-prompt-fixer) | [`sunpole/opencode-prompt-fixer`](https://github.com/sunpole/opencode-prompt-fixer) |

Contacts: **GitHub Issues** in the relevant repository · **Telegram:** [@uNewsLog](https://t.me/uNewsLog) · **Maintainer:** [@sunpole](https://github.com/sunpole).

## 1. GitHub presentation

Every repository keeps the same public surface:

- `README.md` — first screen: badges, current status, **Why use it**, real screenshot, **Quick start**, features, configuration, verification limits, contributing/contacts, license.
- Badges on the first screen: npm version, MIT license, tests count, Telegram [@uNewsLog](https://t.me/uNewsLog).
- `LICENSE` (MIT), `CHANGELOG.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `CREDITS.md`, `PUBLISHING.md`.
- `.github/pull_request_template.md`, `.github/ISSUE_TEMPLATE/bug_report.yml`, `.github/ISSUE_TEMPLATE/feature_request.yml`, `.github/ISSUE_TEMPLATE/config.yml` with Telegram and security links.
- `docs/PLUGIN_STANDARD.md` (this file), `docs/MEDIA.md`, `docs/VERIFICATION.md` (where the plugin has verification records).
- Repository description = short English benefit statement; homepage = npm package URL; topics include `opencode`, `opencode-plugin`, `opencode-desktop`, `opencode-v2`, `desktop-plugin`, `developer-tools` plus plugin-specific topics.
- GitHub Releases and tags follow `vX.Y.Z`, equal to `package.json` version.
- GitHub Actions are not required; deterministic tests run locally before release.
- Social preview: `docs/assets/*-social.png`, 1280×640 PNG, uploaded manually in **Settings → General → Social preview**.

## 2. README first screen

The same order in every plugin:

1. Title and one-line value proposition (English), badges.
2. Current version/status: what is published, what is verified, what is still manual/UNKNOWN.
3. **Why use it** — 3 short user-benefit bullets.
4. Real screenshot from OpenCode Desktop (no personal data, prompts, paths, emails or tokens) — never AI-generated fake UI.
5. **Quick start** with all install channels.
6. Features, configuration, privacy/security notes.
7. Known validation limits and honest status.
8. Contributing, Telegram contact, plugin suite links, license.

The Russian section, when present, keeps the same current version and install commands.

## 3. Install channels (all documented)

Each plugin documents these paths with exact commands:

1. **npm** (recommended): `opencode plugin add <package>@<version>`.
2. **GitHub**: `opencode plugin add github:sunpole/<repo>` or pinned `...#vX.Y.Z`.
3. **Local checkout**: `git clone`, then `./scripts/install.ps1` on Windows or `sh scripts/install.sh` on macOS/Linux; the script copies the plugin package to the OpenCode plugins folder. Do not keep a duplicate `opencode plugin add` entry for the same plugin.
4. **Try without installing**: `opencode-desktop --plugin-dir ./gui` where the plugin has a GUI part; for AB Lab, the local path in `plugins` is documented separately because it has server + GUI + CLI/MCP.
5. **CLI/MCP tools** (AB Lab only): `npm install -g opencode-ab-lab@<version>`, `ab-lab --version`, `ab-lab mcp-config`.

Requirements (OpenCode Desktop 2.6.6+, bundled CLI, GUI contract `1.22`, Node.js for AB Lab) must be visible near the install commands.

## 4. npm package rules

- `package.json` is the single version source: `name`, `version`, `description`, `license`, `author`, `repository`, `homepage`, `bugs`, `keywords`, `files`, `engines`, `scripts`.
- Description = one clear English sentence with searchable keywords (what it does + OpenCode Desktop).
- Keywords include `opencode`, `opencode-plugin`, `opencode-desktop`, `opencode-v2`, `desktop-plugin`, `developer-tools` plus domain words.
- `prepublishOnly` / `npm test` runs version validation and tests. No publish without green tests.
- Do not include secrets, personal data, logs or screenshots with private information.
- README changes after an npm release appear on npm only with the next patch release; keep GitHub and npm release states honest.

## 5. Media standard

- `docs/assets/<plugin>-panel-dark.png` (and optionally light) — real OpenCode Desktop screenshot, cropped without personal data.
- `docs/assets/<plugin>-social.png` — 1280×640 PNG for GitHub social preview; text-only/abstract background is fine, no fake UI.
- `docs/MEDIA.md` — shot list, file names and 30–45 s video script.
- Optional demo GIF (800 px wide, ≤ 5–6 MB) and video (16:9 1080p/30 fps + vertical 1080×1920 for Shorts/Reels); record real UI, no fabricated metrics.
- Never publish personal paths, chat text, emails, tokens, customer data or fake results.

## 6. Collaboration and community

- `CONTRIBUTING.md` explains development setup, tests, project layout, rules, versioning, PR checklist and contacts.
- `CODE_OF_CONDUCT.md` and `SECURITY.md` apply to every repository; vulnerabilities go through GitHub private vulnerability reporting (or the maintainer privately), never public issues.
- Issue forms + PR template + `config.yml` (Telegram contact link and security policy) are enabled.
- To add co-maintainers/collaborators, the owner invites them in **Settings → Collaborators**; contributions are welcome via forks and pull requests.
- Tests must pass (`npm test`); user-visible changes add a `CHANGELOG.md` section and use `npm run version:sync`.
- Never commit secrets, `.env`, tokens, credentials, private prompts, raw logs or personal data.

## 7. Release checklist

- [ ] Tests pass (`npm test` / `npm run version:check`).
- [ ] `CHANGELOG.md` has a top section; version is synced (`npm run version:sync`).
- [ ] `npm pack --dry-run` looks correct (no private/test files unexpectedly).
- [ ] `main` and annotated tag `vX.Y.Z` are pushed; GitHub Release is published.
- [ ] `npm publish --access public` is completed by the owner (2FA in browser).
- [ ] `npm view <package> version` equals the release.
- [ ] Profile updated (`opencode plugin add <package>@<version>` or `opencode plugin update`), location reloaded, `opencode plugin list` shows the version.
- [ ] `PUBLISHING.md`, `docs/VERIFICATION.md`/README status reflect the actual state.
- [ ] Social preview and, when available, real screenshots/GIF/video are updated.
