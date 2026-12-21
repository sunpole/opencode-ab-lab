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

Requirements: Node.js 20+ (for tests and `npm pack`) and OpenCode V2 with the server plugin API 2.5+ for manual checks (developed against OpenCode CLI 2.5.1 and the 2.6.6 server; `opencode plugin add` from GitHub is verified with the Desktop-bundled CLI 2.6.6).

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
| `src/index.ts` | OpenCode V2 server plugin (`u-ab-lab`): event subscription, arm rotation, managed project config, commands `/ab-status` and `/ab-report`, local files |
| `src/core.mjs` | Pure logic (no network; only `node:crypto` from Node): JSONC parsing, config normalization, arm state, event reducer, replay, report builder, embedded AI analysis prompt |
| `test/core.test.mjs` | Deterministic test suite (`npm test`, 20 tests) |
| `examples/ab-lab.example.jsonc` | Example project configuration |
| `scripts/install.ps1`, `scripts/install.sh` | Local install/uninstall helpers (copy the whole package; no CLI or npm needed) |
| `.github/` | Issue and pull request templates |

## Guidelines

- Keep `package.json` and `CHANGELOG.md` versions in sync.
- Keep the plugin dependency-free at runtime: only Node built-ins and `@opencode/plugin`. No network calls, no telemetry.
- Do not add code that reads secrets, provider credentials, `.env` files, or stores assistant text or tool contents. Prompt previews are limited to `promptPreviewChars` (default 60, `0` disables them).
- The plugin may write only:
  - its own data folder (`%LOCALAPPDATA%\opencode\opencode-ab-lab` on Windows, `$XDG_STATE_HOME/opencode/opencode-ab-lab` or `~/.local/state/opencode/opencode-ab-lab` elsewhere, or `OPENCODE_AB_LAB_DIR`);
  - `<project>/.opencode/opencode.jsonc` carrying the `AB-LAB MANAGED FILE (opencode-ab-lab)` marker. A foreign project config must never be overwritten.
- Keep arm switching on session boundaries; never change the arm of an active session.
- Keep report warnings honest: small samples, arm/plugin mismatches, and mixed models must stay visible.
- Add or update a regression test for every behavior change. `npm test` must pass.
- Do not commit `node_modules/`, logs, local data folders, real-session `report.md` / `events.jsonl`, or secrets.
- Describe the manual checks you performed (OpenCode version, what you ran, what you saw) or explicitly write "not performed".
- Commit messages: `AB Lab <version>: <short summary>` for releases, or a clear imperative subject for smaller changes. Disclose AI assistance in commits and pull requests when AI helped.

## Pull request checklist

- [ ] `npm test` passes (20/20 or more).
- [ ] Version bumped in `package.json` and `CHANGELOG.md` (for user-visible changes).
- [ ] Tests added or updated for behavior changes.
- [ ] Data schema changes (`events.jsonl`, `tasks.jsonl`, `sessions.jsonl`, `state.json`) are backward compatible or documented.
- [ ] No network calls, no new runtime dependencies beyond `@opencode/plugin`.
- [ ] Report warnings and privacy limits preserved.
- [ ] No secrets, no private prompts, no unrelated formatting churn.
- [ ] Manual check described (or explicitly not performed, with reason).
- [ ] I agree my contributions are licensed under the MIT License.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
