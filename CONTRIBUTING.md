# Contributing to AB Lab

Спасибо за интерес! / Thank you for your interest! Contributions, bug reports, live A/B testing, and documentation fixes are welcome.

This is an unofficial **server plugin for OpenCode V2** (`@opencode/plugin`). It runs in the OpenCode server that serves OpenCode Desktop (the OpenCode CLI connected to that server loads it too). It is developed with AI assistance — see [CREDITS.md](CREDITS.md).

## Ways to help

- **Bug reports:** use the bug report issue template. Include the plugin version or commit, the OpenCode Desktop version (and the server/CLI version if it differs), OS, installation method, steps to reproduce, expected vs. actual behavior, and redacted logs or report fragments if relevant.
- **Live A/B testing:** the main open validation is a real arm switch A↔B with a real optimization plugin (for example context pruning or shell-output filtering), at least 3 tasks per arm and ideally 10+. Share an anonymized `report.md` and say whether the tested plugin was actually active in arm B and absent in arm A.
- **Translations and docs:** the README keeps English and Russian sections in sync; fixes and clearer wording are welcome.
- **Code and docs:** open an issue first for larger changes (new configuration keys, arm switching rules, data schema changes) so the design can be discussed.

Never post API keys, tokens, provider credentials, private prompts, or unredacted `report.md` / `events.jsonl` files in issues or pull requests: the report and logs can contain short prompt previews, local paths, and model/session metadata. Redact before posting.

## Development

Requirements: Node.js 20+ (for tests and `npm pack`) and OpenCode 2.6.6+ with the server plugin API 2.5+ for manual checks (`opencode plugin add` is verified with the Desktop-bundled CLI 2.6.6).

```sh
git clone https://github.com/sunpole/opencode-ab-lab.git
cd opencode-ab-lab
npm test
```

There is no build step. `src/index.ts` is loaded directly by the OpenCode server (the host runtime executes TypeScript) and imports the pure logic from `src/core.mjs`.

### Try your changes locally

```powershell
# Windows: copies the whole package into %USERPROFILE%\.config\opencode\plugins\opencode-ab-lab
./scripts/install.ps1
```

```sh
# macOS / Linux: copies the whole package into ${XDG_CONFIG_HOME:-$HOME/.config}/opencode/plugins/opencode-ab-lab
sh scripts/install.sh
```

The install scripts copy the package cleanly (they remove the previous installed copy first) and need neither the OpenCode CLI nor npm. OpenCode discovers the plugin folder automatically. Remove it with `-Uninstall` (PowerShell) or `--uninstall` (sh). If you previously added the plugin via `opencode plugin add` or a path in `plugins`, remove that entry first so the plugin is not loaded twice.

Without installing, add the checkout folder to `plugins` in your global `opencode.jsonc`:

```jsonc
{
  "plugins": ["/absolute/path/to/opencode-ab-lab"]
}
```

Saving files reloads plugins loaded by path; otherwise use `/reload` or `opencode service restart`.

To test an isolated profile, point `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `XDG_STATE_HOME`, `XDG_CACHE_HOME` (and `HOME`/`USERPROFILE` on Windows) to a temporary folder and use a separate service port (`opencode service set port <port>`), so your real OpenCode configuration, plugins, and service stay untouched.

## Project layout

| Path | Purpose |
|---|---|
| `src/index.ts` | OpenCode V2 server plugin (`u-ab-lab`): event subscription, experiments, arm rotation, managed project config, RPC handlers, commands `/ab-status`, `/ab-report`, `/ab-rate`, `/ab-pause`, `/ab-stop`, local files |
| `src/core.mjs` | Pure logic (no network; only `node:crypto` from Node): JSONC parsing, config normalization, experiments, arm state, event reducer, replay, report builder, readiness/quality, embedded AI analysis prompt |
| `src/rpc-contract.mjs`, `src/rpc.ts` | RPC contract (id `u-ab-lab`, `RPC_VERSION = 1`): JSON schemas of the methods used by the GUI and typed export `./rpc` |
| `gui/plugin.toml`, `gui/init.js`, `gui/locales/` | GUI part for OpenCode Desktop (contract `1.22`): header indicator, side panel, en/ru locales; talks to the server only via RPC (`server-rpc` capability) |
| `bin/ab-lab.mjs`, `bin/lib/*` | CLI `ab-lab` and MCP server `ab-lab-mcp` (stdio, JSON-RPC 2.0): RPC client, argument parsing, formatting, tool handlers (zero third-party dependencies) |
| `docs/API.md` | Reference for the HTTP RPC API, CLI and MCP setup/tools |
| `docs/VERIFICATION.md` | Verification record for 0.3.0: automated tests, live RPC/CLI/MCP checks, open manual items, how to repeat them |
| `test/core.test.mjs` | Deterministic core test suite (32 tests, part of `npm test`), including project isolation (`sameDirectory`/`sessionBelongsToProject`) |
| `test/cli-mcp.test.mjs` | CLI/MCP/RPC-client tests: mock HTTP RPC server, arg parsing/validation/`--json` outputs, formatting, MCP JSON-RPC and two stdio e2e runs (21 tests) |
| `examples/ab-lab.example.jsonc` | Example project configuration |
| `scripts/sync-version.mjs` | Version sync/check; `package.json` is the single source of truth |
| `scripts/install.ps1`, `scripts/install.sh` | Local install/uninstall helpers (copy the whole package; not shipped in the npm tarball) |
| `.github/` | Issue and pull request templates |

## Guidelines

- Never edit version numbers by hand in `src/core.mjs`, `gui/plugin.toml`, `VERSION.txt` or `README.md`; use the version workflow below.
- Keep the plugin dependency-free at runtime: only Node built-ins and `@opencode/plugin`. No network calls, no telemetry.
- Do not add code that reads secrets, provider credentials, `.env` files, or stores assistant text or tool contents. `promptPreviewChars` defaults to `0` (no prompt previews); an explicitly set old value is kept.
- The plugin may write only:
  - its own data folder (`%LOCALAPPDATA%\opencode\opencode-ab-lab` on Windows, `$XDG_STATE_HOME/opencode/opencode-ab-lab` or `~/.local/state/opencode/opencode-ab-lab` elsewhere, or `OPENCODE_AB_LAB_DIR`);
  - `<project>/.opencode/opencode.jsonc` carrying the `AB-LAB MANAGED FILE (opencode-ab-lab)` marker, plus its `.bak` backup. A foreign project config must never be overwritten;
  - `<project>/.opencode/ab-lab.jsonc` (and its `.bak`) when the user saves experiment settings via the panel/commands; merge unknown keys instead of dropping them.
- GUI part (`gui/`): only the `server-rpc` capability, no direct file access, no RPC handlers that touch files outside the locations above. All statistics, config writes and arm switches live in the server part; validate RPC input and keep the RPC contract versioned (`RPC_VERSION`).
- CLI/MCP (`bin/`): zero third-party dependencies — imports are only `node:` built-ins or relative files, HTTP `fetch` only to the local OpenCode server RPC (no outbound network), no `child_process`. Do not write project files directly from CLI/MCP: everything goes through the same RPC methods. Keep `docs/API.md`, CLI help and MCP tool schemas in sync with RPC changes. Any new RPC method must be added to `src/rpc-contract.mjs`, the server handlers, the CLI/MCP tests, and `docs/API.md`.
- Keep project isolation: OpenCode V2 broadcasts session events to every loaded plugin instance, so filter root `session.created` by `location.directory` (`sessionBelongsToProject`) before tracking a session; subagent sessions without a known parent must be ignored. Never record another project's sessions, tasks or tokens.
- Keep arm switching on session boundaries; never change the arm of an active session.
- Keep report warnings honest: small samples, arm/plugin mismatches, unverified arm checks, parallel sessions, mixed models, other experiments and unrated quality must stay visible.
- Never mix experiments: changing `testedPlugins`/versions starts a new `experimentId`; old tasks stay in history.
- Add or update a regression test for every behavior change. `npm test` must pass.
- Do not commit `node_modules/`, logs, local data folders, real-session `report.md` / `events.jsonl`, or secrets.
- Describe the manual checks you performed (OpenCode version, what you ran, what you saw) or explicitly write "not performed". For the current verification status and repeatable live-check commands, see [docs/VERIFICATION.md](docs/VERIFICATION.md).
- Commit messages: `AB Lab <version>: <short summary>` for releases, or a clear imperative subject for smaller changes. Disclose AI assistance in commits and pull requests when AI helped.

## Versioning and release

`package.json` is the single source of truth for the version. Do not edit versions in other files by hand:

1. Add a `## X.Y.Z — YYYY-MM-DD` section at the top of `CHANGELOG.md`.
2. Set the new version in `package.json` (for example `npm version X.Y.Z --no-git-tag-version`).
3. Run `npm run version:sync`. It validates the `CHANGELOG.md` section and updates `src/core.mjs` (`VERSION`), `gui/plugin.toml` (`version`), the local `VERSION.txt` (if present) and the version references in `README.md` (`opencode-ab-lab@X.Y.Z`, `#vX.Y.Z`, status lines).
4. Run `npm test`. It runs `npm run version:check` first and fails if `package.json`, `src/core.mjs`, `gui/plugin.toml`, `CHANGELOG.md`, and `README.md` disagree.
5. Commit, tag `vX.Y.Z`, push `main` and the tag, create a GitHub Release, then run `npm publish --access public` (the `prepublishOnly` hook runs `npm test` again; publishing needs 2FA confirmation).

`npm run version:check` is also useful in CI. Release tags must be `v<version>` and match `package.json`. `VERSION.txt` is a local mirror excluded from Git and from the npm tarball; the sync script keeps it up to date when it exists.

## Pull request checklist

- [ ] `npm test` passes (59/59 or more, including the version check and the GUI prop guard `pad` instead of `p`).
- [ ] For user-visible changes: `CHANGELOG.md` section added, version bumped in `package.json`, and `npm run version:sync` run.
- [ ] Tests added or updated for behavior changes.
- [ ] Data schema changes (`events.jsonl`, `tasks.jsonl`, `sessions.jsonl`, `state.json`) are backward compatible or documented.
- [ ] No network calls, no new runtime dependencies beyond `@opencode/plugin`.
- [ ] Report warnings and privacy limits preserved.
- [ ] No secrets, no private prompts, no unrelated formatting churn.
- [ ] Manual check described (or explicitly not performed, with reason).
- [ ] I agree my contributions are licensed under the MIT License.

## Contacts and standard

- Questions and ideas: GitHub Issues; Telegram [@uNewsLog](https://t.me/uNewsLog).
- Security reports: follow [SECURITY.md](SECURITY.md).
- Maintainer: [@sunpole](https://github.com/sunpole).
- Presentation/release rules: [docs/PLUGIN_STANDARD.md](docs/PLUGIN_STANDARD.md).

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
