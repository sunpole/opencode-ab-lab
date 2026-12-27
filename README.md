# AB Lab

[![npm](https://img.shields.io/npm/v/opencode-ab-lab.svg)](https://www.npmjs.com/package/opencode-ab-lab) [![license: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE) [![tests](https://img.shields.io/badge/tests-66%2F66-brightgreen)](PUBLISHING.md) [![Telegram](https://img.shields.io/badge/Telegram-@SunPole-26A5E4?logo=telegram&logoColor=white)](https://t.me/SunPole)

**An unofficial server + GUI plugin for OpenCode V2 / OpenCode Desktop** (`opencode-ab-lab`) — automatically compares work without optimization plugins (arm A) and with them (arm B) during normal use, stores local logs, and writes an AI-readable report. The server part runs in the OpenCode server that serves OpenCode Desktop (the OpenCode CLI connected to that server loads it as well); the GUI part adds an indicator and a side panel to OpenCode Desktop. OpenCode and OpenCode Desktop are developed by the OpenCode team ([opencode.ai](https://opencode.ai)); this plugin is not affiliated with or endorsed by the OpenCode team.

**Status:** public repository, version 0.4.2, MIT License. GitHub `main`/tag/release [`v0.4.2`](https://github.com/sunpole/opencode-ab-lab/releases/tag/v0.4.2) and npm `opencode-ab-lab@0.4.2` (`latest`) published 2026-12-28 (registry time 2026-12-27T23:03:34Z; compact **A** / **B** arm buttons in the panel header row next to the tabs, full arm buttons in Diagnostics, `switchArm` with optional `arm`, CLI `--arm`, MCP `arm`). Global CLI and the OpenCode plugin are updated to 0.4.2 (`opencode plugin list` → `u-ab-lab 0.4.2` current). Automated tests: 66/66 pass (`npm test`); live lab smoke test A=1/B=1 with `opencode-dcp@2.0.6` is recorded in [docs/LAB_TEST.md](docs/LAB_TEST.md). Full multi-task A/B (3+ tasks per arm), complete visual Desktop confirmation and interactive TUI commands remain pending.

## Why use it

- Measure whether an optimization plugin (for example `opencode-dcp`) really saves tokens on *your* real projects instead of trusting benchmarks.
- Automatic arm switching (A without tested plugins / B with them), local logs, readiness warnings and an AI-readable `report.md`.
- Control via Desktop panel, CLI and MCP; data stays local and small samples are clearly marked «insufficient data».

![AB Lab panel in OpenCode Desktop 2.6.6](https://raw.githubusercontent.com/sunpole/opencode-ab-lab/main/docs/assets/ab-lab-overview-dark.png)

*AB Lab panel in OpenCode Desktop 2.6.6 (dark theme): Overview tab with arm, block progress and summary.*

## Quick start

### 1. Install from npm or GitHub

Requires OpenCode Desktop 2.6.6+ for the GUI panel (GUI plugin contract `1.22`) and OpenCode 2.6.6+ with the server plugin API 2.5+ for the server part:

```sh
opencode plugin add opencode-ab-lab@0.4.2     # from npm (latest 0.4.2)
opencode plugin add github:sunpole/opencode-ab-lab   # or directly from GitHub
```

To pin a GitHub release: `opencode plugin add github:sunpole/opencode-ab-lab#v0.4.2` (tag `v0.4.2` published 2026-12-28).

Check that the plugin is active: `opencode plugin list` should show `u-ab-lab`. OpenCode reloads plugins automatically; use `/reload` or `opencode service restart` if needed. On first launch OpenCode Desktop asks to approve the GUI part — it requests only the `server-rpc` capability (no network). The indicator `AB Lab · A · 30%` appears in the session header; click it or run the `AB Lab` command to open the side panel.

> If `opencode plugin add` fails with “Plugin package has no server, GUI, or TUI entrypoint” or another package error, your `opencode` CLI is older than 2.6.6. Use the CLI bundled with OpenCode Desktop 2.6.6+ (on Windows: `%LOCALAPPDATA%\Programs\ai.opencode.desktop\opencode-cli.exe`) or option 2.

### 2. Local install (no CLI or npm needed)

```powershell
git clone https://github.com/sunpole/opencode-ab-lab.git
cd opencode-ab-lab
./scripts/install.ps1        # Windows
```

```sh
git clone https://github.com/sunpole/opencode-ab-lab.git
cd opencode-ab-lab
sh scripts/install.sh        # macOS / Linux
```

The script copies the whole package (`package.json`, `src/`, `gui/`, `examples/`, `README.md`, `CHANGELOG.md`, `LICENSE`, `CREDITS.md`, `CONTRIBUTING.md`) to `~/.config/opencode/plugins/opencode-ab-lab` (`%USERPROFILE%\.config\opencode\plugins\opencode-ab-lab` on Windows), where OpenCode discovers plugin package folders automatically. Re-running replaces the installed copy cleanly. Remove it with `-Uninstall` (PowerShell) or `--uninstall` (sh). If you previously added the plugin via `opencode plugin add` or a path in `plugins`, remove that entry first so the plugin is not loaded twice.

### 3. Try without installing

Add the checkout folder to `plugins` in your global `opencode.jsonc`:

```jsonc
{
  "plugins": [
    "C:/path/to/opencode-ab-lab"
  ]
}
```

The path must point to the plugin folder (not to a single file). Remove the entry to uninstall.

## GUI panel (OpenCode Desktop, contract 1.22)

The GUI part (`gui/`) talks to the server part only through RPC (`id: u-ab-lab`, `RPC_VERSION = 1`) and requests the single capability `server-rpc`.

- **Header indicator:** `AB Lab · A · 30%` — current arm and block progress; a red `!` means the actually loaded plugins do not match the arm. Click to open the panel.
- **Side panel «AB Lab» — top row: tabs and two compact arm buttons A / B:**
  - **Panel header row:** right of the tabs **Overview / Result / Settings** there are two compact buttons **A** and **B** (full names in the tooltip: A · standard / B · with plugins). They sit in the header row on every tab; the current arm is highlighted and disabled, clicking the other one switches the arm for the next root session and shows the notice right under the row. Hidden in observe-only mode (no tested plugins).
  - **Overview (default):** compact status — next arm (A — standard work without tested plugins; B — standard work + tested plugins), collection status, experiment, arm-B plugins and an actual-state badge (matches / does NOT match / could not check), block progress by tokens **and** tasks, quick buttons (Pause/Resume, Rebuild report, Stop with confirmation, Start collecting) and a **Summary** card: data readiness + short hint (≥N tasks per arm), three key numbers (Tasks A / B, Tokens/task A→B, B−A), a warnings count with a link to Result, and Good/Bad rating of the latest completed task.
  - **Result:** full A vs B table (tasks, tokens/task, fresh tokens/task, cache read/task, time/task, errors/task, rated good/bad; an empty arm shows “—” instead of 0), per-model breakdown, excluded tasks, all warnings, copy the full report with the AI prompt, open the data folder, and the full `report.md`.
  - **Settings:** the list of tested plugins for arm B (one npm spec per line or comma-separated, e.g. `opencode-dcp@2.0.6`; the plugin must be an OpenCode V2 plugin built on `@opencode/plugin` — V1 plugins that depend on `@opencode-ai/plugin` are not loaded by OpenCode V2), `blockTokens`, `blockTasks`, start arm (applies only to a new experiment; the current arm is switched by the A/B buttons), saving writes `.opencode/ab-lab.jsonc` through RPC (atomic write with a `.bak` backup). Changing the list or a plugin version starts a new experiment. The collapsible **Diagnostics** section also has two full buttons **A · standard** / **B · with plugins** (they close the current block and switch the arm for the next root session).
- **No automatic “helps/hurts” verdict:** the panel shows numbers, warnings and the data readiness tier; the conclusion is left to you or an AI analysis of the report.
- The panel works in the OpenCode Desktop window for the project of the active session; the server part keeps working without the GUI (commands and files below).

## CLI, MCP and HTTP API (0.3.0)

Besides the panel and TUI commands, AB Lab can be driven from a terminal or by an AI through the local OpenCode server RPC (`id: u-ab-lab`). Full reference: [docs/API.md](docs/API.md).

- **CLI `ab-lab`** (installed with the package; no dependencies):

  ```sh
  npm install -g opencode-ab-lab@0.4.2   # current release (latest 0.4.2)
  ab-lab status
  ab-lab config set --plugins opencode-dcp@2.0.6 --block-tasks 1 --start-arm A
  ab-lab report --json      # machine-readable summary; --md for the full report.md
  ab-lab rate good          # rate the latest completed task
  ab-lab stop               # stop and restore the managed project config to standard work (arm A)
  ```

  `--project <dir>` (or `AB_LAB_PROJECT`) targets a specific project; the server URL/password are discovered from `OPENCODE_SERVER_URL`/`OPENCODE_SERVER_PASSWORD` or `~/.config/opencode/service.json`. The project must be open in OpenCode (Desktop or CLI), otherwise its AB Lab instance is not active.
- **MCP server `ab-lab-mcp`** (stdio): tools `ab_lab_status`, `ab_lab_report`, `ab_lab_config_get`, `ab_lab_config_set`, `ab_lab_pause`, `ab_lab_resume`, `ab_lab_start`, `ab_lab_stop`, `ab_lab_rate`, `ab_lab_switch_arm`. `ab-lab mcp-config` prints a ready `mcp.servers.ab-lab` snippet for `opencode.jsonc`; pass `project` (absolute folder) in tool arguments or set `AB_LAB_PROJECT`.
- **HTTP RPC:** `POST http://127.0.0.1:28894/api/rpc/u-ab-lab/<method>` with Basic auth `opencode:<service password>`, body `{"input": {...}}`, response `{"output": {...}}`; methods `status`, `report`, `saveConfig`, `pause`, `rate`, `switchArm` (optional `{"arm": "A" | "B"}`, without it toggles A↔B), `stopExperiment`; project scope via `?location[directory]=<url-encoded path>`. See [docs/API.md](docs/API.md) for schemas and examples.

## Features

- **Automatic A/B arms:** A = standard work without tested plugins, B = standard work with `testedPlugins` from `.opencode/ab-lab.jsonc`. Each new root session gets the current arm; tokens of every step (including subagents) accumulate in a block counter. Before a new root session starts, if the counter has reached `blockTokens` (default 150,000) **or** `blockTasks` (default 5 completed tasks), the arm flips A↔B and the managed project config is rewritten. The current session never switches arms mid-run. Optional time switching: `switchEveryMinutes` (0–10080, 0 = off) flips the arm on the next new root session once that many minutes have passed since the last switch or experiment start. Manual switching: compact **A** / **B** buttons in the panel header next to the tabs (and full A · standard / B · with plugins buttons in Settings → Diagnostics), `switchArm` RPC with an optional `arm`, CLI `ab-lab switch-arm --arm A|B`, MCP `ab_lab_switch_arm` with `arm`; the current session keeps its arm, the selected arm applies to the next new root session and the managed project config is rewritten immediately.
- **Experiments and profiles:** `experimentId` is a fingerprint of the exact `testedPlugins` specs. Changing the list or a plugin version starts a new experiment; old tasks stay in history and are never mixed into the new comparison. Optional `profile` stores the current plugin set under a name in `profiles`; tasks carry `profile`, and the report has an accumulated history section per profile (tasks A/B, tokens per task, cost and tariff estimate).
- **Live parallel-session warning:** status exposes `parallel { activeRoots, parallelActive, warning }`; while two root sessions overlap (or an active session is marked `parallel`) the panel shows a warning, the session chip gets `∥`, and `/ab-status` prints a warning — tasks from those sessions do not enter the clean comparison.
- **Tool breakdown (read / write / shell):** tool events store `name`, chars, output bytes, input bytes and duration; the report has a section with calls, errors, output/input bytes and time per category (read, write, shell, other) and per tool name. Input bytes come from the `execute.before` tool hook (arguments of the call; for `write`/`edit` this is the written-payload estimate).
- **Cost estimate and statistics:** optional `pricing { input, output, cacheRead, cacheWrite }` ($ per 1M tokens) gives an estimated cost kept separate from the provider's actual `cost` (total, per task, per successful `good` task); `0,0,0,0` disables it. The report also includes median, p95, 95% confidence interval of the mean (normal approximation), and paired tasks matched by a short SHA-1 hash of the prompt and the same model.
- **Project isolation (0.3.3+):** OpenCode broadcasts session events to every loaded plugin instance (one per open folder), so each AB Lab instance tracks only root sessions whose `location.directory` matches its project folder; sessions of other open projects are ignored.
- **Managed project config:** only `<project>/.opencode/opencode.jsonc` carrying the `AB-LAB MANAGED FILE (opencode-ab-lab)` marker (arm A → `"plugins": []`, arm B → the tested plugins list). A foreign project config is never overwritten: the plugin falls back to observe-only and reports a warning. Writes are atomic with a `.bak` backup and read-back verification.
- **Observe-only by default:** without `.opencode/ab-lab.jsonc` (or with an empty `testedPlugins`) nothing is switched and no project files are written; the plugin only collects a baseline (arm A).
- **Per-task and per-session metrics:** `input`, `output`, `reasoning`, `cache.read`, `cache.write`, cost, latency, steps, subagent steps and tokens, tool calls and output size, tool/step errors, compactions, auxiliary usage (titles/compaction). Fresh tokens (`input+output+reasoning`) are reported separately from cache tokens.
- **Reliability filters:** at the first prompt of a session the plugin compares the assigned arm with the actually active plugins (`ctx.plugin.list()`). Tasks with an arm mismatch, with an unverified arm check, and tasks from overlapping parallel root sessions are marked and excluded from the B−A comparison; the headline B−A summary uses only models present in both arms (per-model breakdown is included).
- **Readiness levels (orientative, not statistical significance):** 0–2 tasks per arm — insufficient data; 3–9 — first observations; 10–29 — preliminary comparison; 30+ — extended sample. Three tasks per arm only prove that the mechanics work.
- **Quality rating:** `/ab-rate good|bad|1-5` or the panel buttons rate the latest completed task; the rating is stored in `tasks.jsonl` (`quality`) and shown next to token metrics. Without ratings the report and panel explicitly say “task quality is not rated”.
- **Pause ≠ stop:** `paused: true` (`/ab-pause`, panel) stops recording and rotation without touching the arm or project config; stopping (`enabled: false`, `/ab-stop`, panel) stops collection and restores the managed project config to standard work (arm A, no tested plugins).
- **AI-readable report:** `report.md` with readiness, warnings, per-arm summary, B−A delta, per-model breakdown, per-task table with quality, and a ready-to-copy analysis prompt; plus `report.json`, `tasks.jsonl`, `sessions.jsonl`, `events.jsonl`, `state.json`.
- **Commands:** `/ab-status`, `/ab-report`, `/ab-rate good|bad|1-5`, `/ab-pause`, `/ab-stop`.
- **Terminal and AI access:** CLI `ab-lab`, MCP server `ab-lab-mcp` (10 tools `ab_lab_*`) and HTTP RPC — see above and [docs/API.md](docs/API.md).
- **Privacy and safety:** zero network calls, one runtime dependency (`@opencode/plugin`), no answer text or tool content stored, `promptPreviewChars` defaults to `0` (no prompt previews are stored; an explicitly set old value is kept). A short SHA-1 hash of the prompt text (12 hex chars, not the text) is stored for pairing identical prompts.
- **Survives reloads and restarts:** state and tasks are rebuilt from the append-only event log (`events.jsonl` plus rotated archives `events-<ms>.jsonl`); the active log rotates at 20 MB without deleting archives, and startup load time/bytes are shown in `diagnostics`. State, managed config and user config writes are sequential, use temp-file + rename with a `.bak` backup and read-back verification, and a corrupted `state.json` is restored from `state.json.bak`.

## Requirements

- OpenCode Desktop 2.6.6+ (GUI plugin contract `1.22`) for the panel; OpenCode 2.6.6+ with the server plugin API 2.5+ for the server part (verified with the Desktop-bundled CLI 2.6.6).
- Windows, macOS, or Linux. Node.js 20+ is needed only to run the tests and `npm pack`.
- A tested optimization plugin is optional and chosen by you; AB Lab does not install plugins.

## Usage and configuration

Create `<project>/.opencode/ab-lab.jsonc` (see `examples/ab-lab.example.jsonc`):

```jsonc
{
  // Tested optimization plugins for arm B (with version). Do NOT install them globally.
  "testedPlugins": ["opencode-dcp@2.0.6"],
  "blockTokens": 150000,
  "blockTasks": 5,
  "startArm": "A"
}
```

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Disable the plugin in this project; `false` restores the managed project config to arm A |
| `testedPlugins` | `[]` | Optimization plugins for arm B (package specs with versions). Empty = observe only |
| `blockTokens` | `150000` | Arm switch threshold in tokens (minimum 1000) |
| `blockTasks` | `5` | Arm switch threshold in completed root tasks (minimum 0; `0` disables the task threshold) |
| `startArm` | `"A"` | First arm (`"A"` or `"B"`) |
| `manageProjectConfig` | `true` | Manage `<project>/.opencode/opencode.jsonc` |
| `promptPreviewChars` | `0` | Characters of the user prompt kept in logs/report (`0` = none; maximum 300) |
| `paused` | `false` | Pause measurements without changing the arm or project config |

Work as usual, one task per new session. The first sessions run in arm A; once the block counter reaches `blockTokens` OR `blockTasks` completed root tasks, the next new root session runs in arm B, then A again, and so on. Changing `testedPlugins` (names or versions) starts a new experiment automatically.

### Where data lives

`%LOCALAPPDATA%\opencode\opencode-ab-lab\projects\<project-key>\` on Windows; `$XDG_STATE_HOME/opencode/opencode-ab-lab/projects/<project-key>/` (default `~/.local/state/...`) elsewhere; override with `OPENCODE_AB_LAB_DIR`.

| File | Purpose |
|---|---|
| `report.md` | Readiness, warnings, per-arm summary, B−A delta, per-model breakdown, tasks, ready-to-copy AI analysis prompt |
| `report.json` | The same figures in machine-readable form |
| `tasks.jsonl` | One row per finished task (user prompt → end of turn), including `experimentId`, `freshTokens`, `quality` and reliability flags |
| `sessions.jsonl` | One row per known root session (arm, experimentId, actual plugin check, parallel flag) |
| `events.jsonl` | Append-only event log; rotated to `events-<ms>.jsonl` archives at 20 MB (archives are kept and read on startup) |
| `state.json` | Current experiment, arm, block index, tokens and tasks in the block, switch count |

### Understanding the result

1. Open the AB Lab panel or `report.md` (or run `/ab-report`).
2. Check section 1 (warnings and limits): too little data, arm/plugin mismatch, parallel sessions, mixed models, quality not rated, project-config conflict.
3. Look at the readiness level: 0–2 tasks per arm — insufficient; 3–9 — first observations; 10–29 — preliminary comparison; 30+ — extended sample. These are orientative tiers, not statistical significance.
4. Copy the whole report and send it to an AI with the prompt from the last section — or ask OpenCode: “Read `report.md` and analyze it using the prompt in the report”.
5. Token savings are not proof of benefit: days/hours of work and task quality differ. Rate the result of the latest completed task with `/ab-rate good|bad|1-5` or the panel buttons; the report shows ratings next to token metrics and explicitly says when quality is not rated.

### Rules for a clean measurement

- Do not install tested plugins globally — list them only in `testedPlugins`.
- One task per new session; do not continue a session across an arm switch (a session keeps the arm it was created with, and a mismatch is flagged and excluded from the comparison).
- Do not run tasks in parallel root sessions during a measurement: overlapping sessions are marked `parallel` and excluded from the clean comparison.
- Changing the list or a version of a tested plugin starts a new experiment; old tasks stay in history.
- If the project already has its own `.opencode/opencode.jsonc`, automatic switching is not applied (foreign file). Remove or rename it for the experiment, or set `manageProjectConfig: false`.
- After a switch OpenCode reloads plugins — this is expected and happens between tasks.
- `enabled: false` / `/ab-stop` / “Stop experiment” restores the managed project config to standard work (arm A); `paused` only stops recording and rotation.

## Development and tests

Requirements: Node.js 20+. There is no build step: `src/index.ts` is loaded directly by the OpenCode server and imports pure logic from `src/core.mjs` and safe file writes from `src/fs-store.mjs`; the GUI part `gui/init.js` is plain CommonJS loaded by OpenCode Desktop (contract `1.22`). Communication goes through RPC `u-ab-lab` (`src/rpc-contract.mjs`, `src/rpc.ts`). The CLI/MCP layer lives in `bin/` (zero dependencies; only `node:` built-ins and the local server RPC) and is documented in `docs/API.md`. What was verified for 0.3.4/0.3.5, 0.4.0 and 0.4.1–0.4.2 (npm and GitHub releases 2026-12-28) is recorded in [docs/VERIFICATION.md](docs/VERIFICATION.md).

```sh
git clone https://github.com/sunpole/opencode-ab-lab.git
cd opencode-ab-lab
npm test
```

`npm test` runs 66 deterministic tests (`node --test`): 37 core tests — JSONC parsing, config validation and defaults (including schedule, profiles and pricing), package/plugin matching, actual plugin state, project keys, project isolation (`sameDirectory`/`sessionBelongsToProject`), experiment ids, arm rotation by tokens OR tasks OR time, state v2 restore/reset, managed-config guard, the event reducer (tasks, subagents, tool breakdown read/write/shell/bytes/duration, compactions, quality ratings, parallel flags, replay), report aggregation with exclusions, per-model breakdown, tools table, p95/CI/paired tasks, cost estimate, profile history, readiness tiers, quality summary, the RPC contract (including `switchArm` with `arm: A|B`), GUI manifest/locale consistency, a static guard that the plugin source contains no network calls, process spawning, or `eval` — plus 21 tests for the CLI/MCP layer (including `switch-arm --arm` and MCP `arm`), 5 `fs-store` tests (`.bak` recovery, fallback crash, event-log archives), 1 GUI mock-host race, and 2 subscription/features integration tests (CASE-0027 and schedule/profile/tool/parallel status plus direct A/B arm selection).

See [CONTRIBUTING.md](CONTRIBUTING.md) for the project layout, local install helpers, and guidelines. `npm pack --dry-run` shows the package contents; [docs/VERIFICATION.md](docs/VERIFICATION.md) lists the verification status of each claim and how to repeat the checks.

Versioning: `package.json` is the single source of truth. After adding a `CHANGELOG.md` section and changing `version`, run `npm run version:sync` — it updates `src/core.mjs` (`VERSION`), `gui/plugin.toml`, the local `VERSION.txt` (if present) and the version references in this README. `npm test` runs `npm run version:check` first and fails if `package.json`, `src/core.mjs`, `gui/plugin.toml`, `CHANGELOG.md`, and `README.md` disagree; `prepublishOnly` runs `npm test` before `npm publish`.

## Known validation limits

- **Verified:** 66/66 deterministic tests (including GUI guards: `pad` instead of `p`, `status-info-bg`, contextual `feedback`, `hdr.filter(Boolean)`, three tabs, `statCol`/`armValue`, no old `renderControls`, compact A/B arm buttons in the header row next to the tabs and full buttons in Diagnostics, project-switch race; subscription-race CASE-0027 and integration of schedule/profile/prompt hash/tool bytes/parallel warning/direct A/B switch; fs-store `.bak`, fallback crash and event-log archive tests; project isolation; report delta “—” when one arm has no tasks); live checks of 0.3.0/0.3.4/0.3.5 on OpenCode 2.6.6; 0.3.5, 0.4.0 and 0.4.2 published to npm (`latest` = 0.4.2; global CLI `ab-lab` updated to 0.4.2; global OpenCode plugin entry updated to `opencode-ab-lab@0.4.2`, `plugin list`/`plugin check` show `u-ab-lab 0.4.2` current, server status shows `AB Lab v0.4.2`); GitHub releases `v0.4.1` and `v0.4.2` published 2026-12-28; live lab smoke A=1/B=1 with `opencode-dcp@2.0.6` in [docs/LAB_TEST.md](docs/LAB_TEST.md); detailed records in [docs/VERIFICATION.md](docs/VERIFICATION.md). Live visual confirmation of the new 0.4.2 header buttons in Desktop by the user, a full multi-task A/B (3+ tasks per arm), interactive TUI commands and 10,000-task journal timing in OpenCode remain UNKNOWN.
- **GUI panel:** RPC envelope unwrapping and host enum validation were fixed in 0.2.1/0.2.2; 0.3.2 replaced the invalid `p` prop with `pad`; 0.3.3 completed the design audit; 0.3.4 reorganized the panel into Overview / Result / Settings tabs with a compact Summary card; 0.4.0 added profile/schedule/tariff fields in Settings, live parallel warning on Overview and the chip, tool/cost/profile lines on Result; 0.4.1 added direct arm buttons; 0.4.2 moved them to the panel header row next to the tabs as compact **A** / **B** buttons (visible on every tab, full names in the tooltip, the current arm is highlighted, switching applies to the next root session; Diagnostics keeps full **A · standard** / **B · with plugins** buttons). Visual confirmation in Desktop 2.6.6 of the 0.4.2 header buttons by the user is still to be done (server already reports `AB Lab v0.4.2`).
- **Live A/B validation (partial):** the mechanics passed the recorded smoke test with `opencode-dcp@2.0.6` (A=1, B=1, DCP active only in B, both tasks included; see [docs/LAB_TEST.md](docs/LAB_TEST.md)). A full multi-task A/B (3+ tasks per arm), quality ratings and complete visual Desktop confirmation are still pending; the real A/B trial in a normal project is not yet statistically meaningful.
- `/ab-status`, `/ab-report`, `/ab-rate`, `/ab-pause`, `/ab-stop` are registered by the plugin but were not exercised interactively in the TUI at release time.
- Tasks differ in complexity and length; the report is an observational A/B comparison and includes warnings for small samples, mixed models, invalid-arm tasks and unrated quality. It does not prove that a plugin helps or hurts.
- Only the OpenCode V2 plugin APIs are supported (V1 plugins are not). Internal OpenCode 2.5.x/2.6.x event names are used (`session.execution.*`, `session.step.*`, `session.inbox.enqueued`); future releases may change them; status diagnostics shows `lastEventAt`, event counts and compatibility, but there is no separate compatibility indicator in the UI yet.
- Event log rotation: `events.jsonl` is archived to `events-<ms>.jsonl` when it reaches 20 MB, archives are never deleted and all are read/parsed at startup; startup time for a 10,000-task journal in OpenCode has not been measured (UNKNOWN). `diagnostics.eventsLoadMs`/`eventsBytes` expose startup cost.
- There is no inter-process lock: run one OpenCode instance per project during an experiment; two processes writing the same project data/config can overwrite each other's `state.json` or managed config.
- Sequential blocks are not automatically balanced on identical tasks, but the report now adds median, p95, 95% CI of the mean (normal approximation), paired deltas for tasks with identical prompt SHA-1 hash and model, tariff-based cost estimate and cost per successful (`good`) task. With small samples these remain descriptive; token savings alone do not prove benefit.
- The runtime dependency is declared as `@opencode/plugin: ^2.5.0` (verified against OpenCode 2.6.6; an exhaustive version matrix is not maintained).

## Contributing, credits, license

- **Contributing:** see [CONTRIBUTING.md](CONTRIBUTING.md); bug reports and feature ideas are welcome via GitHub Issues. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).
- **AI-assisted development:** this plugin was developed with the help of **DeepSeek V4.1 Flash 1214 (Max)** (`deepseek-v4.1-flash`, reasoning effort `max`). See [CREDITS.md](CREDITS.md).
- **License:** [MIT](LICENSE). Maintainer: [@sunpole](https://github.com/sunpole).
- **Security:** see [SECURITY.md](SECURITY.md). Release checklist: [PUBLISHING.md](PUBLISHING.md).

---

# AB Lab (русский)

**Неофициальный серверный + GUI-плагин для OpenCode V2 / OpenCode Desktop** (`opencode-ab-lab`) — во время обычной работы автоматически сравнивает режим без плагинов оптимизации (плечо A) и с ними (плечо B), пишет локальные логи и отчёт для ИИ-анализа. Серверная часть работает в сервере OpenCode, который обслуживает OpenCode Desktop (CLI OpenCode, подключённый к этому серверу, тоже его загружает); GUI-часть добавляет индикатор и боковую панель в OpenCode Desktop. OpenCode и OpenCode Desktop развивает команда OpenCode ([opencode.ai](https://opencode.ai)); это неофициальный общественный плагин, не связанный с командой OpenCode и не одобренный ею.

**Состояние:** публичный репозиторий, версия 0.4.2, лицензия MIT. GitHub `main`/тег/релиз [`v0.4.2`](https://github.com/sunpole/opencode-ab-lab/releases/tag/v0.4.2) и npm `opencode-ab-lab@0.4.2` (`latest`) опубликованы 28.12.2026 (время в реестре 2026-12-27T23:03:34Z; компактные кнопки **A** / **B** в шапке панели рядом с вкладками, полные кнопки в «Диагностике», `switchArm` с необязательным `arm`, CLI `--arm`, MCP `arm`). Глобальный CLI и плагин OpenCode обновлены до 0.4.2 (`opencode plugin list` → `u-ab-lab 0.4.2` current). Автотесты: 66/66 проходят (`npm test`); живой лабораторный smoke-тест A=1/B=1 с `opencode-dcp@2.0.6` записан в [docs/LAB_TEST.md](docs/LAB_TEST.md). Полный A/B на 3+ задачи на плечо, полная визуальная проверка Desktop и интерактивные TUI-команды ещё впереди.

## Быстрая установка

### 1. Из npm или GitHub

Нужен OpenCode Desktop 2.6.6+ для GUI-панели (GUI-контракт `1.22`) и OpenCode 2.6.6+ с серверным plugin API 2.5+ для серверной части:

```sh
opencode plugin add opencode-ab-lab@0.4.2     # из npm (latest 0.4.2)
opencode plugin add github:sunpole/opencode-ab-lab   # или напрямую с GitHub
```

Закрепить версию: `opencode plugin add github:sunpole/opencode-ab-lab#v0.4.2` (тег `v0.4.2` опубликован 28.12.2026).

Проверьте, что плагин активен: `opencode plugin list` должен показать `u-ab-lab`. OpenCode перезагружает плагины автоматически; при необходимости используйте `/reload` или `opencode service restart`. При первом запуске OpenCode Desktop попросит подтвердить GUI-часть — она запрашивает только capability `server-rpc` (без сети). Индикатор `AB Lab · A · 30%` появится в заголовке сессии; клик по нему или команда `AB Lab` открывает боковую панель.

> Если `opencode plugin add` пишет «Plugin package has no server, GUI, or TUI entrypoint» или другую ошибку пакета, значит ваш CLI `opencode` старее 2.6.6. Используйте CLI из комплекта OpenCode Desktop 2.6.6+ (в Windows: `%LOCALAPPDATA%\Programs\ai.opencode.desktop\opencode-cli.exe`) или способ 2.

### 2. Локальная установка (не нужны CLI и npm)

```powershell
git clone https://github.com/sunpole/opencode-ab-lab.git
cd opencode-ab-lab
./scripts/install.ps1        # Windows
```

```sh
git clone https://github.com/sunpole/opencode-ab-lab.git
cd opencode-ab-lab
sh scripts/install.sh        # macOS / Linux
```

Скрипт копирует **весь пакет** (`package.json`, `src/`, `gui/`, `examples/`, `README.md`, `CHANGELOG.md`, `LICENSE`, `CREDITS.md`, `CONTRIBUTING.md`) в `~/.config/opencode/plugins/opencode-ab-lab` (в Windows — `%USERPROFILE%\.config\opencode\plugins\opencode-ab-lab`), откуда OpenCode подхватывает папки-плагины автоматически. Повторный запуск заменяет установленную копию начисто. Удаление: `-Uninstall` (PowerShell) или `--uninstall` (sh). Если плагин уже был добавлен через `opencode plugin add` или путь в `plugins`, сначала уберите ту запись, чтобы плагин не загружался дважды.

### 3. Попробовать без установки

Добавьте папку репозитория в `plugins` глобального `opencode.jsonc`:

```jsonc
{
  "plugins": [
    "C:/path/to/opencode-ab-lab"
  ]
}
```

Путь должен указывать на папку плагина (не на отдельный файл). Чтобы удалить — уберите запись.

## Интерфейс (OpenCode Desktop, contract 1.22)

GUI-часть (`gui/`) общается с серверной частью только через RPC (`id: u-ab-lab`, `RPC_VERSION = 1`) и запрашивает единственную capability `server-rpc`.

- **Индикатор в заголовке сессии:** `AB Lab · A · 30%` — текущее плечо и прогресс блока; красный `!` означает, что фактически загруженные плагины не совпадают с плечом. Клик открывает панель.
- **Боковая панель «AB Lab» — верхняя строка: вкладки и две компактные кнопки плеч A / B:**
  - **Шапка панели:** справа в строке вкладок **«Обзор / Результат / Настройки»** — две компактные кнопки **A** и **B** (полные названия в подсказке: A · стандарт / B · с плагинами). Они видны в шапке на любой вкладке; текущее плечо подсвечено и не нажимается повторно, нажатие другой кнопки включает выбранное плечо для следующей корневой сессии и показывает уведомление прямо под строкой вкладок. В режиме наблюдения (нет проверяемых плагинов) скрыты.
  - **Обзор (по умолчанию):** компактный статус — следующее плечо (A — стандартная работа без проверяемых плагинов; B — стандартная работа + проверяемые плагины), статус сбора, эксперимент, плагины B и бейдж фактического состояния (совпадает / НЕ совпадает / не удалось проверить), прогресс блока по токенам **и** задачам, быстрые кнопки (Пауза/Продолжить, Пересобрать отчёт, Остановить с подтверждением, Запустить сбор) и карточка **«Итог»**: готовность данных + короткая подсказка (≥N задач на плечо), три ключевые цифры (Задач A/B, Токенов/задачу A→B, B−A), счётчик предупреждений со ссылкой на «Результат» и оценка последней завершённой задачи «Хорошо/Плохо».
  - **Результат:** полная таблица A vs B (задачи, токенов/задачу, свежих токенов/задачу, кэш-чтение/задачу, время/задачу, ошибок/задачу, оценено good/bad; пустое плечо показывается как «—», а не 0), разбивка по моделям, исключённые задачи, все предупреждения, копирование полного отчёта с промтом для ИИ, открытие папки данных и просмотр `report.md`.
  - **Настройки:** список проверяемых плагинов для плеча B (по одной npm-спецификации в строке или через запятую, например `opencode-dcp@2.0.6`; плагин должен быть плагином OpenCode V2 на `@opencode/plugin` — плагины V1, зависящие от `@opencode-ai/plugin`, OpenCode V2 не загружает), `blockTokens`, `blockTasks`, стартовое плечо (только для нового эксперимента; текущее плечо переключают кнопки A/B), сохранение записывает `.opencode/ab-lab.jsonc` через RPC (атомарно, с резервной копией `.bak`). Изменение списка или версии плагина начинает новый эксперимент. В сворачиваемой **«Диагностике»** здесь тоже две полные кнопки **A · стандарт** / **B · с плагинами** (закрывают текущий блок и включают выбранное плечо для следующих корневых сессий).
- **Автоматического вердикта «помогает/мешает» нет:** панель показывает цифры, предупреждения и уровень готовности данных; вывод остаётся за тобой или ИИ-анализом отчёта.
- Панель работает в окне OpenCode Desktop для проекта активной сессии; серверная часть продолжает работать и без GUI (команды и файлы ниже).

## CLI, MCP и HTTP API (0.3.0)

Кроме панели и TUI-команд, AB Lab можно использовать из терминала и из ИИ через RPC локального сервера OpenCode (`id: u-ab-lab`). Полный справочник — [docs/API.md](docs/API.md).

- **CLI `ab-lab`** (ставится вместе с пакетом, без зависимостей):

  ```sh
  npm install -g opencode-ab-lab@0.4.2   # current release (latest 0.4.2)
  ab-lab status
  ab-lab config set --plugins opencode-dcp@2.0.6 --block-tasks 1 --start-arm A
  ab-lab report --json      # машиночитаемая сводка; --md — полный report.md
  ab-lab rate good          # оценить последнюю завершённую задачу
  ab-lab stop               # остановить и вернуть управляемый проектный конфиг в стандарт (плечо A)
  ```

  `--project <dir>` (или `AB_LAB_PROJECT`) — нужный проект; адрес и пароль сервера берутся из `OPENCODE_SERVER_URL`/`OPENCODE_SERVER_PASSWORD` или `~/.config/opencode/service.json`. Проект должен быть открыт в OpenCode (Desktop или CLI), иначе его экземпляр AB Lab не активен.
- **MCP-сервер `ab-lab-mcp`** (stdio): инструменты `ab_lab_status`, `ab_lab_report`, `ab_lab_config_get`, `ab_lab_config_set`, `ab_lab_pause`, `ab_lab_resume`, `ab_lab_start`, `ab_lab_stop`, `ab_lab_rate`, `ab_lab_switch_arm`. `ab-lab mcp-config` печатает готовый фрагмент `mcp.servers.ab-lab` для `opencode.jsonc`; в аргументах инструментов передавайте `project` (абсолютную папку) или задайте `AB_LAB_PROJECT`.
- **HTTP RPC:** `POST http://127.0.0.1:28894/api/rpc/u-ab-lab/<method>` с Basic-авторизацией `opencode:<пароль сервиса>`, тело `{"input": {...}}`, ответ `{"output": {...}}`; методы `status`, `report`, `saveConfig`, `pause`, `rate`, `switchArm` (необязательно `{"arm": "A" | "B"}`, без него — переключение A↔B), `stopExperiment`; проект — через `?location[directory]=<url-encoded путь>`. Схемы и примеры — в [docs/API.md](docs/API.md).

## Возможности

- **Автоматические плечи A/B:** A — стандартная работа без проверяемых плагинов, B — стандартная работа + `testedPlugins` из `.opencode/ab-lab.jsonc`. Каждая новая корневая сессия получает текущее плечо; токены каждого шага (включая субагентов) прибавляются к счётчику блока. Перед началом новой корневой сессии, если счётчик достиг `blockTokens` (по умолчанию 150 000) **или** `blockTasks` (по умолчанию 5 завершённых задач), плечо переключается A↔B и управляемый проектный конфиг переписывается. Текущая сессия плечо посреди работы не меняет. Опционально — переключение по времени: `switchEveryMinutes` (0–10080, 0 — выкл.) переключает плечо на границе новой корневой сессии, когда прошло указанное число минут с прошлого переключения или старта эксперимента. Ручное переключение: компактные кнопки **A** / **B** в шапке панели рядом с вкладками (и полные кнопки A · стандарт / B · с плагинами в «Настройках» → «Диагностика»), RPC `switchArm` с необязательным `arm`, CLI `ab-lab switch-arm --arm A|B`, MCP `ab_lab_switch_arm` с `arm`; текущая сессия сохраняет своё плечо, выбранное включается для следующей новой корневой сессии, а управляемый проектный конфиг переписывается сразу.
- **Эксперименты и профили:** `experimentId` — отпечаток точных спецификаций `testedPlugins`. Изменение списка или версии плагина начинает новый эксперимент; старые задачи остаются в истории и не смешиваются с новым сравнением. Необязательный `profile` сохраняет набор плагинов под именем в `profiles`; задачи получают поле `profile`, а в отчёте есть раздел накопленной истории по профилям (задачи A/B, токены/задачу, cost и оценка по тарифу).
- **Живое предупреждение о параллельной сессии:** статус отдаёт `parallel { activeRoots, parallelActive, warning }`; при двух активных корневых сессиях (или активной сессии с флагом `parallel`) панель показывает предупреждение, чип получает `∥`, `/ab-status` выводит предупреждение — задачи этих сессий не попадают в чистое сравнение.
- **Детализация по инструментам (read / write / shell):** события инструментов хранят имя, символы, байты вывода, байты входа и длительность; в отчёте есть таблица вызовов, ошибок, байт и времени по категориям (чтение, запись, shell, прочие) и по именам инструментов. Байты входа берутся из хука `execute.before` по аргументам вызова (для `write`/`edit` это оценка записанного).
- **Оценка стоимости и статистика:** опциональный `pricing { input, output, cacheRead, cacheWrite }` ($ за 1M токенов) даёт оценку стоимости отдельно от фактического `cost` провайдера (сумма, на задачу, на успешную задачу good); `0,0,0,0` выключает оценку. В отчёт также добавлены медиана, p95, 95% доверительный интервал среднего (нормальное приближение) и парные задачи с одинаковым SHA-1 хешем промпта и моделью.
- **Изоляция проектов (0.3.3+):** OpenCode рассылает события сессий всем загруженным экземплярам плагина (по одному на каждую открытую папку), поэтому каждый экземпляр AB Lab учитывает только корневые сессии, у которых `location.directory` совпадает с папкой его проекта; сессии других открытых проектов игнорируются.
- **Управляемый проектный конфиг:** только `<проект>/.opencode/opencode.jsonc` с меткой `AB-LAB MANAGED FILE (opencode-ab-lab)` (плечо A → `"plugins": []`, плечо B → список проверяемых плагинов). Чужой проектный конфиг не перезаписывается: плагин переходит в режим наблюдения и пишет предупреждение в отчёт. Запись атомарная, с резервной копией `.bak` и проверкой чтением после записи.
- **По умолчанию — только наблюдение:** без `.opencode/ab-lab.jsonc` (или с пустым `testedPlugins`) плечи не переключаются и файлы проекта не изменяются; плагин собирает базовый замер (плечо A).
- **Метрики по задачам и сессиям:** `input`, `output`, `reasoning`, `cache.read`, `cache.write`, стоимость, задержки, шаги, шаги и токены субагентов, вызовы инструментов и размер их вывода, ошибки шагов и инструментов, компакции, aux-расходы (заголовок/компакция). Свежие токены (`input+output+reasoning`) показываются отдельно от токенов кэша.
- **Фильтры достоверности:** на первом запросе сессии плагин сравнивает назначенное плечо с фактически активными плагинами (`ctx.plugin.list()`). Задачи с несовпадением плеча, с невыполненной проверкой и из пересекающихся параллельных корневых сессий помечаются и исключаются из сравнения B−A; основная сводка B−A считается только по моделям, представленным в обоих плечах (разбивка по моделям входит в отчёт).
- **Уровни готовности (ориентиры, не статистическая значимость):** 0–2 задачи на плечо — недостаточно данных; 3–9 — первые наблюдения; 10–29 — предварительное сравнение; 30+ — расширенная выборка. Три задачи на плечо — только проверка работоспособности механики.
- **Оценка качества:** `/ab-rate good|bad|1-5` или кнопки в панели оценивают последнюю завершённую задачу; оценка хранится в `tasks.jsonl` (`quality`) и показывается рядом с метриками токенов. Без оценок отчёт и панель явно пишут «качество выполнения задач не оценено».
- **Пауза ≠ остановка:** `paused: true` (`/ab-pause`, панель) останавливает запись и ротацию, не трогая плечо и проектный конфиг; остановка (`enabled: false`, `/ab-stop`, панель) прекращает сбор и возвращает управляемый проектный конфиг в стандартную работу (плечо A, без проверяемых плагинов).
- **Отчёт для ИИ:** `report.md` с готовностью данных, предупреждениями, сводкой по плечам, разницей B−A, разбивкой по моделям, таблицей задач с качеством и готовым запросом для ИИ-анализа; плюс `report.json`, `tasks.jsonl`, `sessions.jsonl`, `events.jsonl`, `state.json`.
- **Команды:** `/ab-status`, `/ab-report`, `/ab-rate good|bad|1-5`, `/ab-pause`, `/ab-stop`.
- **Доступ из терминала и для ИИ:** CLI `ab-lab`, MCP-сервер `ab-lab-mcp` (10 инструментов `ab_lab_*`) и HTTP RPC — см. выше и [docs/API.md](docs/API.md).
- **Приватность и безопасность:** ноль сетевых вызовов, одна runtime-зависимость (`@opencode/plugin`), тексты ответов и содержимое инструментов не сохраняются, `promptPreviewChars` по умолчанию `0` (превью запросов не хранятся; явно заданное старое значение сохраняется). Для парных задач хранится короткий SHA-1 хеш текста промпта (12 hex-символов), не сам текст.
- **Устойчивость к перезагрузкам:** состояние и задачи восстанавливаются из журнала событий (`events.jsonl` и архивы `events-<ms>.jsonl`); активный журнал ротируется при 20 МБ, архивы не удаляются, время и объём загрузки видны в `diagnostics`. Запись состояния, управляемого и пользовательского конфигов — последовательная, через временный файл и `rename`, с резервной копией `.bak` и проверкой чтением; повреждённый `state.json` восстанавливается из `state.json.bak`.

## Требования

- OpenCode Desktop 2.6.6+ (GUI-контракт плагинов `1.22`) для панели; OpenCode 2.6.6+ с серверным plugin API 2.5+ для серверной части (проверено встроенным CLI 2.6.6 из OpenCode Desktop).
- Windows, macOS или Linux. Node.js 20+ нужен только для тестов и `npm pack`.
- Проверяемый плагин оптимизации — на ваш выбор и не обязателен; AB Lab сам плагины не устанавливает.

## Использование и настройка

Создайте `<проект>/.opencode/ab-lab.jsonc` (пример — `examples/ab-lab.example.jsonc`):

```jsonc
{
  // Проверяемые плагины оптимизации для плеча B (с версией). Глобально их ставить НЕ нужно.
  "testedPlugins": ["opencode-dcp@2.0.6"],
  "blockTokens": 150000,
  "blockTasks": 5,
  "startArm": "A"
}
```

| Ключ | По умолчанию | Смысл |
|---|---|---|
| `enabled` | `true` | Выключить плагин в этом проекте; `false` возвращает управляемый проектный конфиг в плечо A |
| `testedPlugins` | `[]` | Плагины оптимизации для плеча B (пакет с версией). Пусто — только наблюдение |
| `blockTokens` | `150000` | Порог переключения плеча в токенах (минимум 1000) |
| `blockTasks` | `5` | Порог переключения плеча по завершённым корневым задачам (минимум 0; `0` — выключить) |
| `startArm` | `"A"` | Первое плечо (`"A"` или `"B"`) |
| `manageProjectConfig` | `true` | Управлять `<проект>/.opencode/opencode.jsonc` |
| `promptPreviewChars` | `0` | Сколько символов запроса хранить в логах/отчёте (`0` — не хранить; максимум 300) |
| `paused` | `false` | Пауза измерений: плечо и проектный конфиг не меняются |

Работайте как обычно: одна задача — новая сессия. Первые сессии идут в плече A; когда счётчик блока достигнет `blockTokens` ИЛИ `blockTasks` завершённых корневых задач, следующая новая корневая сессия пойдёт в плече B, затем снова A и так далее. Изменение `testedPlugins` (имён или версий) автоматически начинает новый эксперимент.

### Где лежат данные

`%LOCALAPPDATA%\opencode\opencode-ab-lab\projects\<ключ-проекта>\` в Windows; в остальных системах — `$XDG_STATE_HOME/opencode/opencode-ab-lab/projects/<ключ-проекта>/` (по умолчанию `~/.local/state/...`); переопределяется переменной `OPENCODE_AB_LAB_DIR`.

| Файл | Назначение |
|---|---|
| `report.md` | Готовность данных, предупреждения, сводка по плечам, разница B−A, разбивка по моделям, задачи, готовый запрос для ИИ-анализа |
| `report.json` | Те же цифры машинно |
| `tasks.jsonl` | По строке на завершённую задачу (запрос пользователя → конец хода), включая `experimentId`, `freshTokens`, `quality` и флаги достоверности |
| `sessions.jsonl` | По строке на известную корневую сессию (плечо, experimentId, проверка фактических плагинов, флаг parallel) |
| `events.jsonl` | Журнал событий; по нему состояние восстанавливается после перезапуска |
| `state.json` | Текущий эксперимент, плечо, номер блока, токены и задачи в блоке, число переключений |

### Как понять результат

1. Откройте панель AB Lab или `report.md` (или выполните `/ab-report`).
2. Проверьте раздел 1 (предупреждения и ограничения): мало данных, несовпадение плеча и плагинов, параллельные сессии, разные модели, качество не оценено, конфликт конфига.
3. Посмотрите уровень готовности: 0–2 задачи на плечо — недостаточно; 3–9 — первые наблюдения; 10–29 — предварительное сравнение; 30+ — расширенная выборка. Это ориентиры по числу задач, а не статистическая значимость.
4. Скопируйте отчёт целиком и отправьте ИИ текст из последнего раздела — или напишите в OpenCode: «Прочитай `report.md` и проанализируй по запросу из отчёта».
5. Экономия токенов сама по себе не доказывает пользу: задачи различаются по сложности, а качество результата надо оценивать отдельно. Оцените последнюю завершённую задачу командой `/ab-rate good|bad|1-5` или кнопками в панели — оценки появятся в отчёте рядом с метриками токенов, а без них отчёт и панель явно пишут «качество не оценено».

### Правила честного замера

- Не устанавливайте проверяемые плагины глобально — только указывайте их в `testedPlugins`.
- Одна задача — новая сессия; не продолжайте сессию после смены плеча (сессия остаётся в том плече, в котором создана, а несовпадение помечается и исключается из сравнения).
- Не запускайте задачи в параллельных корневых сессиях во время замера: пересекающиеся сессии помечаются `parallel` и исключаются из чистого сравнения.
- Изменение списка или версии проверяемого плагина начинает новый эксперимент; старые задачи остаются в истории.
- Если в проекте уже есть свой `.opencode/opencode.jsonc`, автоматическое переключение не сработает (чужой файл). Уберите/переименуйте его на время замера или задайте `manageProjectConfig: false`.
- После переключения OpenCode перезагружает плагины — это ожидаемо и происходит между задачами.
- `enabled: false` / `/ab-stop` / «Остановить эксперимент» возвращают управляемый проектный конфиг в стандартную работу (плечо A); `paused` только останавливает запись и ротацию.

## Разработка и тесты

Нужен Node.js 20+. Шага сборки нет: `src/index.ts` загружается сервером OpenCode напрямую и импортирует чистую логику из `src/core.mjs` и безопасную запись файлов из `src/fs-store.mjs`; GUI-часть `gui/init.js` — обычный CommonJS, загружаемый OpenCode Desktop (contract `1.22`). Связь — через RPC `u-ab-lab` (`src/rpc-contract.mjs`, `src/rpc.ts`). CLI/MCP-слой лежит в `bin/` (без зависимостей; только встроенные модули `node:` и RPC локального сервера) и описан в `docs/API.md`. Что именно проверено для 0.3.4/0.3.5, 0.4.0 и 0.4.1–0.4.2 (npm- и GitHub-релизы 28.12.2026) — в [docs/VERIFICATION.md](docs/VERIFICATION.md).

```sh
git clone https://github.com/sunpole/opencode-ab-lab.git
cd opencode-ab-lab
npm test
```

`npm test` запускает 66 детерминированных тестов (`node --test`): 37 core-тестов — разбор JSONC, проверка конфига и значений по умолчанию (включая расписание, профили и тариф), сопоставление пакетов и плагинов, фактическое состояние плагинов, ключи проектов, изоляция проектов (`sameDirectory`/`sessionBelongsToProject`), идентификаторы экспериментов, переключение плеч по токенам ИЛИ задачам ИЛИ времени, восстановление/сброс состояния v2, защита управляемого конфига, свёртка событий (задачи, субагенты, инструменты read/write/shell с байтами и временем, компакции, оценки качества, флаги parallel, replay), сборка отчёта с исключениями, разбивка по моделям, таблица инструментов, p95/ДИ/парные задачи, оценка стоимости, история профилей, уровни готовности, сводка качества, RPC-контракт (включая `switchArm` с `arm: A|B`), согласованность GUI-манифеста и локалей, статическая проверка отсутствия сети/процессов/`eval`; 21 тест CLI/MCP-слоя (включая `switch-arm --arm` и MCP `arm`); 5 тестов `fs-store` (`.bak`, сбой запасной записи, архивы журнала); 1 mock-тест GUI (гонка при переключении проекта); 2 интеграционных теста подписки/возможностей (CASE-0027 и расписание/профиль/инструменты/parallel в статусе + прямое переключение плеч A/B).

Структура проекта, локальные скрипты установки и правила — в [CONTRIBUTING.md](CONTRIBUTING.md). Состав пакета показывает `npm pack --dry-run`; статус проверок и как их повторить — в [docs/VERIFICATION.md](docs/VERIFICATION.md).

Версионирование: единственный источник — `package.json`. После добавления раздела в `CHANGELOG.md` и изменения `version` выполните `npm run version:sync` — скрипт обновит `src/core.mjs` (`VERSION`), `gui/plugin.toml`, локальный `VERSION.txt` (если есть) и ссылки на версию в `README.md`. `npm test` сначала запускает `npm run version:check` и падает при расхождении `package.json`, `src/core.mjs`, `gui/plugin.toml`, `CHANGELOG.md` и `README.md`; `prepublishOnly` запускает `npm test` перед `npm publish`.

## Известные ограничения проверки

- **Проверено:** 66/66 детерминированных тестов (включая GUI-guard: `pad` вместо `p`, `status-info-bg`, `feedback`, `hdr.filter(Boolean)`, три вкладки, `statCol`/`armValue`, компактные кнопки A/B в шапке рядом с вкладками и полные кнопки в «Диагностике», mock-тест гонки проекта; mock-тест CASE-0027 и интеграционный тест: расписание/профиль/хеш промпта/байты инструментов/живое предупреждение `parallel` + прямое переключение A/B; тесты `fs-store` на `.bak`, сбой запасной записи и архивы журнала; изоляцию проектов; дельту «—»); живые проверки 0.3.0/0.3.4/0.3.5 на OpenCode 2.6.6; 0.3.5, 0.4.0 и 0.4.2 опубликованы в npm (`latest` = 0.4.2; глобальный CLI `ab-lab` обновлён до 0.4.2; глобальный плагин OpenCode обновлён до `opencode-ab-lab@0.4.2`, `plugin list`/`plugin check` показывают `u-ab-lab 0.4.2` current, серверный статус — `AB Lab v0.4.2`); GitHub-релизы `v0.4.1` и `v0.4.2` опубликованы 28.12.2026; живой smoke A=1/B=1 с `opencode-dcp@2.0.6` в [docs/LAB_TEST.md](docs/LAB_TEST.md); подробный отчёт — в [docs/VERIFICATION.md](docs/VERIFICATION.md). Живая визуальная проверка новых кнопок 0.4.2 в Desktop пользователем, полный A/B 3+ задачи на плечо, интерактивные TUI-команды и время загрузки журнала на 10 000 задач — UNKNOWN.
- **GUI-панель:** разворачивание RPC-обёртки `{ output }` и проверка enum-свойств хоста исправлены в 0.2.1/0.2.2; в 0.3.2 несуществующий prop `p` заменён на `pad`; в 0.3.3 завершён аудит дизайна; в 0.3.4 панель перестроена во вкладки «Обзор / Результат / Настройки» с компактной карточкой «Итог»; в 0.4.0 добавлены поля профиля/расписания/тарифа в «Настройках», живое предупреждение о параллельной сессии в «Обзоре» и чипе, строки инструментов/стоимости/профилей в «Результате»; в 0.4.1 добавлены прямые кнопки плеч; в 0.4.2 они перенесены в шапку панели рядом с вкладками — компактные **A** / **B** (видны на любой вкладке, полные названия в подсказке, текущее плечо подсвечено, переключение действует со следующей корневой сессии; в «Диагностике» остались полные кнопки **A · стандарт** / **B · с плагинами**). Визуальное подтверждение в OpenCode Desktop 2.6.6 новых кнопок 0.4.2 — за пользователем (сервер уже отвечает `AB Lab v0.4.2`).
- **Ещё не проверено с настоящим плагином оптимизации:** реальное переключение A↔B в обычном проекте (загрузка/выгрузка проверяемого плагина после перезаписи управляемого конфига). Пробный прогон 0.3.0 в `F:\SYSTEM_DATA_WIN11\Temp\opencode\ab-trial` оказался недействительным из-за утечки событий между проектами; для 0.3.4 подготовлен чистый пробный проект `F:\SYSTEM_DATA_WIN11\Temp\opencode\ab-trial-v2`. Переход в плечо B и фактическая загрузка плагина в B пока не подтверждены. Статус: IN PROGRESS / UNKNOWN. См. [docs/VERIFICATION.md](docs/VERIFICATION.md).
- Команды `/ab-status`, `/ab-report`, `/ab-rate`, `/ab-pause`, `/ab-stop` зарегистрированы плагином, но на момент выпуска не нажимались в интерактивном TUI.
- Задачи различаются по сложности и длине; отчёт — наблюдательное сравнение A/B с предупреждениями о малой выборке, разных моделях, недостоверных задачах и неоценённом качестве. Он не доказывает, что плагин помогает или мешает.
- Поддерживается только plugin API OpenCode V2 (плагины V1 не подходят). Используются внутренние имена событий OpenCode 2.5.x/2.6.x (`session.execution.*`, `session.step.*`, `session.inbox.enqueued`); в будущих выпусках OpenCode они могут измениться; в `diagnostics` статуса есть `lastEventAt`, счётчики событий и строка совместимости, но отдельного индикатора совместимости в UI пока нет.
- Журнал событий ротируется: при 20 МБ `events.jsonl` переносится в архив `events-<ms>.jsonl`, архивы не удаляются и все читаются при старте; время загрузки журнала на 10 000 задач в OpenCode не измерялось (UNKNOWN), стоимость старта видна в `diagnostics.eventsLoadMs`/`eventsBytes`.
- Межпроцессной блокировки нет: во время эксперимента запускайте один экземпляр OpenCode на проект; два процесса могут перезаписать `state.json` или управляемый конфиг друг друга.
- Последовательные блоки A/B не сбалансированы автоматически по одинаковым задачам, но отчёт теперь добавляет медиану, p95, 95% ДИ среднего (нормальное приближение), парные разницы для задач с одинаковым SHA-1 хешем промпта и моделью, оценку стоимости по тарифу и стоимость успешной задачи (`good`). На малой выборке это описательные метрики; экономия токенов сама по себе не доказывает пользу.
- Runtime-зависимость объявлена как `@opencode/plugin: ^2.5.0` (проверено на OpenCode 2.6.6; полная матрица версий не ведётся).

## Участие, лицензия, благодарности

- **Как помочь:** [CONTRIBUTING.md](CONTRIBUTING.md); сообщения об ошибках и идеи — через GitHub Issues. Соблюдайте [Code of Conduct](CODE_OF_CONDUCT.md).
- **Разработка с помощью ИИ:** **DeepSeek V4.1 Flash 1214 (Max)** (`deepseek-v4.1-flash`, reasoning effort `max`) — см. [CREDITS.md](CREDITS.md).
- **Лицензия:** [MIT](LICENSE). Сопровождающий: [@sunpole](https://github.com/sunpole).
- **Безопасность:** [SECURITY.md](SECURITY.md). Чек-лист релиза: [PUBLISHING.md](PUBLISHING.md).
- **Пакет в npm:** текущий `latest` — 0.4.2 (опубликована 28.12.2026, время в реестре 2026-12-27T23:03:34Z); глобальный CLI обновлён до 0.4.2; плагин в глобальном конфиге OpenCode — `opencode-ab-lab@0.4.2`; GitHub releases v0.4.1/v0.4.2 — 28.12.2026; живой smoke-тест A/B записан в [docs/LAB_TEST.md](docs/LAB_TEST.md).
- Версии: единственный источник — `package.json`; `npm run version:sync` обновляет `src/core.mjs`, `VERSION.txt` и ссылки в README, `npm test` проверяет согласованность (подробнее — в [CONTRIBUTING.md](CONTRIBUTING.md)).

---

## OpenCode plugins by sunpole

| Plugin | What it does |
|---|---|
| [Model Health](https://github.com/sunpole/opencode-model-health) | Live model health, prices and availability in an OpenCode Desktop side panel |
| [Go Usage Pin](https://github.com/sunpole/opencode-go-usage-pin) | Pinned OpenCode Go limits (5h / weekly / monthly) with accurate alerts |
| [AB Lab](https://github.com/sunpole/opencode-ab-lab) | A/B test OpenCode optimization plugins on your real projects |
| [Prompt Fixer](https://github.com/sunpole/opencode-prompt-fixer) | Proofreads Russian prompts — typos, keyboard layout, punctuation — before sending |

**Contacts:** GitHub Issues in this repository · Telegram [@SunPole](https://t.me/SunPole) · Maintainer [@sunpole](https://github.com/sunpole) · [Plugin standard](docs/PLUGIN_STANDARD.md)
