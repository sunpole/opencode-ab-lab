# AB Lab

**An unofficial server + GUI plugin for OpenCode V2 / OpenCode Desktop** (`opencode-ab-lab`) — automatically compares work without optimization plugins (arm A) and with them (arm B) during normal use, stores local logs, and writes an AI-readable report. The server part runs in the OpenCode server that serves OpenCode Desktop (the OpenCode CLI connected to that server loads it as well); the GUI part adds an indicator and a side panel to OpenCode Desktop. OpenCode and OpenCode Desktop are developed by the OpenCode team ([opencode.ai](https://opencode.ai)); this plugin is not affiliated with or endorsed by the OpenCode team.

**Status:** public repository, version 0.3.5, MIT License. npm publication: 0.3.4 is the latest published release; 0.3.5 is prepared and pending publication. Automated tests: 59/59 pass (`npm test`); detailed verification results are in [docs/VERIFICATION.md](docs/VERIFICATION.md). Version 0.2.0 added the OpenCode Desktop GUI panel (contract `1.22`) and hardened the measurement core (experiments, exclusion of unreliable tasks, task-count threshold, quality rating); version 0.3.0 added the `ab-lab` CLI, the `ab-lab-mcp` MCP server and `docs/API.md`; version 0.3.2 fixed what live checks and the Desktop screenshot revealed: cross-project event leakage (each AB Lab instance now records only sessions of its own project folder) and missing card/panel padding in the GUI (the invalid `p` prop was replaced with `pad`); version 0.3.3 finishes the GUI design audit (visible info box in observe-only mode, action feedback shown in the card where the button was pressed, stale “0.2.x” footer removed, truncation for flexible row labels, progress warning on the task threshold) and stops showing a misleading −100% B−A delta when one arm has no tasks yet; version 0.3.4 reorganizes the panel into three tabs (Overview / Result / Settings) so the overview is a compact, scannable status + key numbers + actions + rating screen instead of a long text wall; version 0.3.5 hardens state writes (`.bak` backup, fallback write check, restore from `state.json.bak` if the main state is corrupted) and fixes the GUI project-switch race where an action started in the previous project could overwrite the new project's panel. A full arm switch A↔B with a real optimization plugin and the interactive checks in Desktop/TUI are still to be validated manually (see Known validation limits).

## Quick start

### 1. Install from npm or GitHub

Requires OpenCode Desktop 2.6.6+ for the GUI panel (GUI plugin contract `1.22`) and OpenCode 2.6.6+ with the server plugin API 2.5+ for the server part:

```sh
opencode plugin add opencode-ab-lab@0.3.5     # from npm (pending 0.3.5 publication; npm latest is 0.3.4)
opencode plugin add github:sunpole/opencode-ab-lab   # or directly from GitHub
```

To pin a GitHub release: `opencode plugin add github:sunpole/opencode-ab-lab#v0.3.5`.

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
- **Side panel «AB Lab» — three tabs:**
  - **Overview (default):** compact status — next arm (A — standard work without tested plugins; B — standard work + tested plugins), collection status, experiment, arm-B plugins and an actual-state badge (matches / does NOT match / could not check), block progress by tokens **and** tasks, quick buttons (Pause/Resume, Rebuild report, Stop with confirmation, Start collecting) and a **Summary** card: data readiness + short hint (≥N tasks per arm), three key numbers (Tasks A / B, Tokens/task A→B, B−A), a warnings count with a link to Result, and Good/Bad rating of the latest completed task.
  - **Result:** full A vs B table (tasks, tokens/task, fresh tokens/task, cache read/task, time/task, errors/task, rated good/bad; an empty arm shows “—” instead of 0), per-model breakdown, excluded tasks, all warnings, copy the full report with the AI prompt, open the data folder, and the full `report.md`.
  - **Settings:** the list of tested plugins for arm B (one npm spec per line or comma-separated, e.g. `opencode-dcp@2.0.6`; the plugin must be an OpenCode V2 plugin built on `@opencode/plugin` — V1 plugins that depend on `@opencode-ai/plugin` are not loaded by OpenCode V2), `blockTokens`, `blockTasks`, start arm; saving writes `.opencode/ab-lab.jsonc` through RPC (atomic write with a `.bak` backup). Changing the list or a plugin version starts a new experiment. Forced A↔B switching lives in the collapsible **Diagnostics** section here only.
- **No automatic “helps/hurts” verdict:** the panel shows numbers, warnings and the data readiness tier; the conclusion is left to you or an AI analysis of the report.
- The panel works in the OpenCode Desktop window for the project of the active session; the server part keeps working without the GUI (commands and files below).

## CLI, MCP and HTTP API (0.3.0)

Besides the panel and TUI commands, AB Lab can be driven from a terminal or by an AI through the local OpenCode server RPC (`id: u-ab-lab`). Full reference: [docs/API.md](docs/API.md).

- **CLI `ab-lab`** (installed with the package; no dependencies):

  ```sh
  npm install -g opencode-ab-lab@0.3.5   # 0.3.5 is pending publication; npm latest is 0.3.4
  ab-lab status
  ab-lab config set --plugins opencode-dcp@2.0.6 --block-tasks 1 --start-arm A
  ab-lab report --json      # machine-readable summary; --md for the full report.md
  ab-lab rate good          # rate the latest completed task
  ab-lab stop               # stop and restore the managed project config to standard work (arm A)
  ```

  `--project <dir>` (or `AB_LAB_PROJECT`) targets a specific project; the server URL/password are discovered from `OPENCODE_SERVER_URL`/`OPENCODE_SERVER_PASSWORD` or `~/.config/opencode/service.json`. The project must be open in OpenCode (Desktop or CLI), otherwise its AB Lab instance is not active.
- **MCP server `ab-lab-mcp`** (stdio): tools `ab_lab_status`, `ab_lab_report`, `ab_lab_config_get`, `ab_lab_config_set`, `ab_lab_pause`, `ab_lab_resume`, `ab_lab_start`, `ab_lab_stop`, `ab_lab_rate`, `ab_lab_switch_arm`. `ab-lab mcp-config` prints a ready `mcp.servers.ab-lab` snippet for `opencode.jsonc`; pass `project` (absolute folder) in tool arguments or set `AB_LAB_PROJECT`.
- **HTTP RPC:** `POST http://127.0.0.1:28894/api/rpc/u-ab-lab/<method>` with Basic auth `opencode:<service password>`, body `{"input": {...}}`, response `{"output": {...}}`; methods `status`, `report`, `saveConfig`, `pause`, `rate`, `switchArm`, `stopExperiment`; project scope via `?location[directory]=<url-encoded path>`. See [docs/API.md](docs/API.md) for schemas and examples.

## Features

- **Automatic A/B arms:** A = standard work without tested plugins, B = standard work with `testedPlugins` from `.opencode/ab-lab.jsonc`. Each new root session gets the current arm; tokens of every step (including subagents) accumulate in a block counter. Before a new root session starts, if the counter has reached `blockTokens` (default 150,000) **or** `blockTasks` (default 5 completed tasks), the arm flips A↔B and the managed project config is rewritten. The current session never switches arms mid-run.
- **Experiments are isolated:** `experimentId` is a fingerprint of the exact `testedPlugins` specs. Changing the list or a plugin version starts a new experiment; old tasks stay in history and are never mixed into the new comparison.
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
- **Privacy and safety:** zero network calls, one runtime dependency (`@opencode/plugin`), no answer text or tool content stored, `promptPreviewChars` defaults to `0` (no prompt previews are stored; an explicitly set old value is kept).
- **Survives reloads and restarts:** state and tasks are rebuilt from the append-only `events.jsonl`; state, managed config and user config writes are sequential, use temp-file + rename with a `.bak` backup and read-back verification, and a corrupted `state.json` is restored from `state.json.bak`.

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
| `events.jsonl` | Append-only event log; state is rebuilt from it after restarts |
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

Requirements: Node.js 20+. There is no build step: `src/index.ts` is loaded directly by the OpenCode server and imports pure logic from `src/core.mjs` and safe file writes from `src/fs-store.mjs`; the GUI part `gui/init.js` is plain CommonJS loaded by OpenCode Desktop (contract `1.22`). Communication goes through RPC `u-ab-lab` (`src/rpc-contract.mjs`, `src/rpc.ts`). The CLI/MCP layer lives in `bin/` (zero dependencies; only `node:` built-ins and the local server RPC) and is documented in `docs/API.md`. What was verified for 0.3.4 (published) and 0.3.5 (local audit branch) is recorded in [docs/VERIFICATION.md](docs/VERIFICATION.md).

```sh
git clone https://github.com/sunpole/opencode-ab-lab.git
cd opencode-ab-lab
npm test
```

`npm test` runs 58 deterministic tests (`node --test`): 32 core tests — JSONC parsing, config validation and defaults, package/plugin matching, actual plugin state, project keys, project isolation (`sameDirectory`/`sessionBelongsToProject`: foreign sessions are dropped before tracking), experiment ids, arm rotation by tokens OR tasks, state v2 restore/reset, managed-config guard, the event reducer (tasks, subagents, tools, compactions, quality ratings, parallel flags, replay), report aggregation with exclusions, per-model breakdown, readiness tiers, quality summary, the RPC contract, GUI manifest/locale consistency, a static guard that the plugin source contains no network calls, process spawning, or `eval` (with `@opencode/plugin` as the only dependency) — plus 21 tests for the CLI/MCP layer: RPC client against a local mock HTTP server (auth, `location[directory]`, `{output}`, error mapping, timeouts), CLI argument parsing/validation/formatting and `--json` outputs, MCP JSON-RPC (`initialize`, `ping`, notifications, `tools/list`, `tools/call`, error codes), and two end-to-end stdio runs of `bin/ab-lab-mcp.mjs`; 4 `fs-store` tests for `.bak` backup, read-back verification and simulated crashes during fallback writes; and 1 GUI mock-host test for the project-switch race.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the project layout, local install helpers, and guidelines. `npm pack --dry-run` shows the package contents; [docs/VERIFICATION.md](docs/VERIFICATION.md) lists the verification status of each claim and how to repeat the checks.

Versioning: `package.json` is the single source of truth. After adding a `CHANGELOG.md` section and changing `version`, run `npm run version:sync` — it updates `src/core.mjs` (`VERSION`), `gui/plugin.toml`, the local `VERSION.txt` (if present) and the version references in this README. `npm test` runs `npm run version:check` first and fails if `package.json`, `src/core.mjs`, `gui/plugin.toml`, `CHANGELOG.md`, and `README.md` disagree; `prepublishOnly` runs `npm test` before `npm publish`.

## Known validation limits

- **Verified:** 59/59 deterministic tests (including GUI guards: `pad` instead of `p`, `status-info-bg` for the observe-only box, contextual `feedback` in `quick`/`rating`/`settings`/`diag`, `hdr.filter(Boolean)`, no stale `0.2.x` footer, three tabs `tab.overview`/`tab.result`/`tab.settings`, `statCol`/`armValue`, no old `renderControls`, project-switch race mock test; subscription-race mock test (CASE-0027: event subscription starts before setup awaits and the first root session is captured while foreign sessions are ignored); fs-store backup/recovery and simulated fallback crash tests; project isolation; report delta is “—” when one arm has no tasks); live checks of 0.3.0 on OpenCode 2.6.6; 0.3.4 published, installed globally, loaded in the real profile after `POST /api/location/reload` (`u-ab-lab 0.3.4`, `{server, rpc, gui}` active), CLI `0.3.4`, MCP stdio `ab-lab-mcp 0.3.4` with 10 tools; live project isolation on the multi-project profile: a new headless session in `ab-iso-check-034` was recorded only in that project's data folder (0 new events in 058/059/akits/installers/sovet/ab-trial); a mocked UI-host render pass of the 0.3.4 panel (Overview/Result/Settings, observe-only 28/0, configured 3/3, offline) with no null children or errors; detailed record and remaining manual checks in [docs/VERIFICATION.md](docs/VERIFICATION.md).
- **GUI panel:** RPC envelope unwrapping and host enum validation were fixed in 0.2.1/0.2.2; 0.3.2 replaced the invalid `p` prop with `pad`; 0.3.3 completed the design audit (visible observe-only info box, contextual action notices/errors, no stale loading footer, truncation in narrow rows, progress warning when the task threshold is reached); 0.3.4 reorganizes the panel into Overview / Result / Settings tabs with a compact Summary card. Visual confirmation in OpenCode Desktop 2.6.6 after installing 0.3.4 is still to be done by the user.
- **Not verified yet against a real optimization plugin:** an actual A↔B switch in a normal project (tested plugin loading/unloading after the managed config rewrite). The 0.3.0 trial in `F:\SYSTEM_DATA_WIN11\Temp\opencode\ab-trial` was invalidated by the cross-project event leak (a session from another folder was counted); a clean trial project `F:\SYSTEM_DATA_WIN11\Temp\opencode\ab-trial-v2` is prepared for 0.3.4. The switch to arm B and actual plugin load in arm B are still unconfirmed. Status: IN PROGRESS / UNKNOWN. See [docs/VERIFICATION.md](docs/VERIFICATION.md).
- `/ab-status`, `/ab-report`, `/ab-rate`, `/ab-pause`, `/ab-stop` are registered by the plugin but were not exercised interactively in the TUI at release time.
- Tasks differ in complexity and length; the report is an observational A/B comparison and includes warnings for small samples, mixed models, invalid-arm tasks and unrated quality. It does not prove that a plugin helps or hurts.
- Only the OpenCode V2 plugin APIs are supported (V1 plugins are not). Internal OpenCode 2.5.x/2.6.x event names are used (`session.execution.*`, `session.step.*`, `session.inbox.enqueued`); future OpenCode releases may change them, and there is no separate compatibility indicator yet (the status shows `lastEventAt` and the actual-plugin badge).
- `events.jsonl` has no automatic size limit or rotation yet and is read/parsed in full at startup; for long experiments archive or rotate it manually while the plugin is stopped or start a fresh project folder. Startup time for a 10,000-task journal was not measured in OpenCode (UNKNOWN).
- There is no inter-process lock: run one OpenCode instance per project during an experiment; two processes writing the same project data/config can overwrite each other's `state.json` or managed config.
- Sequential A/B blocks are not paired on identical tasks. The report already includes median tokens/fresh tokens/latency, but not p95, confidence intervals, paired experiments or cost per successful task; token savings alone do not prove benefit.
- The runtime dependency is declared as `@opencode/plugin: ^2.5.0` (verified against OpenCode 2.6.6); a verified-version matrix is not maintained yet.

## Contributing, credits, license

- **Contributing:** see [CONTRIBUTING.md](CONTRIBUTING.md); bug reports and feature ideas are welcome via GitHub Issues. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).
- **AI-assisted development:** this plugin was developed with the help of **DeepSeek V4.1 Flash 1214 (Max)** (`deepseek-v4.1-flash`, reasoning effort `max`). See [CREDITS.md](CREDITS.md).
- **License:** [MIT](LICENSE). Maintainer: [@sunpole](https://github.com/sunpole).
- **Security:** see [SECURITY.md](SECURITY.md). Release checklist: [PUBLISHING.md](PUBLISHING.md).

---

# AB Lab (русский)

**Неофициальный серверный + GUI-плагин для OpenCode V2 / OpenCode Desktop** (`opencode-ab-lab`) — во время обычной работы автоматически сравнивает режим без плагинов оптимизации (плечо A) и с ними (плечо B), пишет локальные логи и отчёт для ИИ-анализа. Серверная часть работает в сервере OpenCode, который обслуживает OpenCode Desktop (CLI OpenCode, подключённый к этому серверу, тоже его загружает); GUI-часть добавляет индикатор и боковую панель в OpenCode Desktop. OpenCode и OpenCode Desktop развивает команда OpenCode ([opencode.ai](https://opencode.ai)); это неофициальный общественный плагин, не связанный с командой OpenCode и не одобренный ею.

**Состояние:** публичный репозиторий, версия 0.3.5, лицензия MIT. В npm опубликована версия 0.3.4; 0.3.5 подготовлена и ждёт публикации. Автотесты: 59/59 проходят (`npm test`); подробные результаты проверок — в [docs/VERIFICATION.md](docs/VERIFICATION.md). Версия 0.2.0 добавила GUI-панель OpenCode Desktop (contract `1.22`) и усилила измерительное ядро (эксперименты, исключение недостоверных задач, порог по задачам, оценка качества); версия 0.3.0 добавила CLI `ab-lab`, MCP-сервер `ab-lab-mcp` и `docs/API.md`; версия 0.3.2 исправила то, что нашли живые проверки и скриншот Desktop: утечку событий между проектами (каждый экземпляр AB Lab теперь записывает только сессии своей папки проекта) и пропавшие отступы карточек/панели в GUI (несуществующий prop `p` заменён на `pad`); версия 0.3.3 завершает аудит дизайна GUI (видимая информационная плашка в режиме наблюдения, уведомления/ошибки в карточке, где нажали кнопку, убран устаревший футер «0.2.x», обрезка длинных подписей в строках, предупреждение прогресс-бара при достижении порога задач) и убирает ложную дельту −100% B−A, когда задачи есть только в одном плече; версия 0.3.4 перестраивает панель в три вкладки («Обзор / Результат / Настройки»): обзор — компактный экран со статусом, ключевыми цифрами, быстрыми действиями и оценкой вместо длинной стены текста; версия 0.3.5 укрепляет запись состояния (резервная `.bak`, проверка чтением после запасной записи, восстановление из `state.json.bak` при повреждении основного файла) и исправляет гонку GUI при переключении проекта, когда ответ действия из прошлого проекта мог затереть панель нового; в 0.3.5 также исправлена гонка подписки на события (CASE-0027): подписка стартует до первых `await` setup и первая сессия после открытия location не теряется. Полное переключение A↔B с настоящим плагином оптимизации и интерактивные проверки в Desktop/TUI ещё предстоит проверить вручную (см. «Известные ограничения проверки»).

## Быстрая установка

### 1. Из npm или GitHub

Нужен OpenCode Desktop 2.6.6+ для GUI-панели (GUI-контракт `1.22`) и OpenCode 2.6.6+ с серверным plugin API 2.5+ для серверной части:

```sh
opencode plugin add opencode-ab-lab@0.3.5     # из npm (0.3.5 готовится к публикации; в npm latest — 0.3.4)
opencode plugin add github:sunpole/opencode-ab-lab   # или напрямую с GitHub
```

Закрепить версию: `opencode plugin add github:sunpole/opencode-ab-lab#v0.3.5`.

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
- **Боковая панель «AB Lab» — три вкладки:**
  - **Обзор (по умолчанию):** компактный статус — следующее плечо (A — стандартная работа без проверяемых плагинов; B — стандартная работа + проверяемые плагины), статус сбора, эксперимент, плагины B и бейдж фактического состояния (совпадает / НЕ совпадает / не удалось проверить), прогресс блока по токенам **и** задачам, быстрые кнопки (Пауза/Продолжить, Пересобрать отчёт, Остановить с подтверждением, Запустить сбор) и карточка **«Итог»**: готовность данных + короткая подсказка (≥N задач на плечо), три ключевые цифры (Задач A/B, Токенов/задачу A→B, B−A), счётчик предупреждений со ссылкой на «Результат» и оценка последней завершённой задачи «Хорошо/Плохо».
  - **Результат:** полная таблица A vs B (задачи, токенов/задачу, свежих токенов/задачу, кэш-чтение/задачу, время/задачу, ошибок/задачу, оценено good/bad; пустое плечо показывается как «—», а не 0), разбивка по моделям, исключённые задачи, все предупреждения, копирование полного отчёта с промтом для ИИ, открытие папки данных и просмотр `report.md`.
  - **Настройки:** список проверяемых плагинов для плеча B (по одной npm-спецификации в строке или через запятую, например `opencode-dcp@2.0.6`; плагин должен быть плагином OpenCode V2 на `@opencode/plugin` — плагины V1, зависящие от `@opencode-ai/plugin`, OpenCode V2 не загружает), `blockTokens`, `blockTasks`, стартовое плечо; сохранение записывает `.opencode/ab-lab.jsonc` через RPC (атомарно, с резервной копией `.bak`). Изменение списка или версии плагина начинает новый эксперимент. Принудительное переключение A↔B — только в сворачиваемой **«Диагностике»** здесь.
- **Автоматического вердикта «помогает/мешает» нет:** панель показывает цифры, предупреждения и уровень готовности данных; вывод остаётся за тобой или ИИ-анализом отчёта.
- Панель работает в окне OpenCode Desktop для проекта активной сессии; серверная часть продолжает работать и без GUI (команды и файлы ниже).

## CLI, MCP и HTTP API (0.3.0)

Кроме панели и TUI-команд, AB Lab можно использовать из терминала и из ИИ через RPC локального сервера OpenCode (`id: u-ab-lab`). Полный справочник — [docs/API.md](docs/API.md).

- **CLI `ab-lab`** (ставится вместе с пакетом, без зависимостей):

  ```sh
  npm install -g opencode-ab-lab@0.3.5   # 0.3.5 готовится к публикации; в npm latest — 0.3.4
  ab-lab status
  ab-lab config set --plugins opencode-dcp@2.0.6 --block-tasks 1 --start-arm A
  ab-lab report --json      # машиночитаемая сводка; --md — полный report.md
  ab-lab rate good          # оценить последнюю завершённую задачу
  ab-lab stop               # остановить и вернуть управляемый проектный конфиг в стандарт (плечо A)
  ```

  `--project <dir>` (или `AB_LAB_PROJECT`) — нужный проект; адрес и пароль сервера берутся из `OPENCODE_SERVER_URL`/`OPENCODE_SERVER_PASSWORD` или `~/.config/opencode/service.json`. Проект должен быть открыт в OpenCode (Desktop или CLI), иначе его экземпляр AB Lab не активен.
- **MCP-сервер `ab-lab-mcp`** (stdio): инструменты `ab_lab_status`, `ab_lab_report`, `ab_lab_config_get`, `ab_lab_config_set`, `ab_lab_pause`, `ab_lab_resume`, `ab_lab_start`, `ab_lab_stop`, `ab_lab_rate`, `ab_lab_switch_arm`. `ab-lab mcp-config` печатает готовый фрагмент `mcp.servers.ab-lab` для `opencode.jsonc`; в аргументах инструментов передавайте `project` (абсолютную папку) или задайте `AB_LAB_PROJECT`.
- **HTTP RPC:** `POST http://127.0.0.1:28894/api/rpc/u-ab-lab/<method>` с Basic-авторизацией `opencode:<пароль сервиса>`, тело `{"input": {...}}`, ответ `{"output": {...}}`; методы `status`, `report`, `saveConfig`, `pause`, `rate`, `switchArm`, `stopExperiment`; проект — через `?location[directory]=<url-encoded путь>`. Схемы и примеры — в [docs/API.md](docs/API.md).

## Возможности

- **Автоматические плечи A/B:** A — стандартная работа без проверяемых плагинов, B — стандартная работа + `testedPlugins` из `.opencode/ab-lab.jsonc`. Каждая новая корневая сессия получает текущее плечо; токены каждого шага (включая субагентов) прибавляются к счётчику блока. Перед началом новой корневой сессии, если счётчик достиг `blockTokens` (по умолчанию 150 000) **или** `blockTasks` (по умолчанию 5 завершённых задач), плечо переключается A↔B и управляемый проектный конфиг переписывается. Текущая сессия плечо посреди работы не меняет.
- **Эксперименты изолированы:** `experimentId` — отпечаток точных спецификаций `testedPlugins`. Изменение списка или версии плагина начинает новый эксперимент; старые задачи остаются в истории и не смешиваются с новым сравнением.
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
- **Приватность и безопасность:** ноль сетевых вызовов, одна runtime-зависимость (`@opencode/plugin`), тексты ответов и содержимое инструментов не сохраняются, `promptPreviewChars` по умолчанию `0` (превью запросов не хранятся; явно заданное старое значение сохраняется).
- **Устойчивость к перезагрузкам:** состояние и задачи восстанавливаются из журнала `events.jsonl`; запись состояния, управляемого и пользовательского конфигов — последовательная, через временный файл и `rename`, с резервной копией `.bak` и проверкой чтением; повреждённый `state.json` восстанавливается из `state.json.bak`.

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

Нужен Node.js 20+. Шага сборки нет: `src/index.ts` загружается сервером OpenCode напрямую и импортирует чистую логику из `src/core.mjs` и безопасную запись файлов из `src/fs-store.mjs`; GUI-часть `gui/init.js` — обычный CommonJS, загружаемый OpenCode Desktop (contract `1.22`). Связь — через RPC `u-ab-lab` (`src/rpc-contract.mjs`, `src/rpc.ts`). CLI/MCP-слой лежит в `bin/` (без зависимостей; только встроенные модули `node:` и RPC локального сервера) и описан в `docs/API.md`. Что именно проверено для 0.3.4 (опубликована) и 0.3.5 (локальная ветка аудита) — в [docs/VERIFICATION.md](docs/VERIFICATION.md).

```sh
git clone https://github.com/sunpole/opencode-ab-lab.git
cd opencode-ab-lab
npm test
```

`npm test` запускает 59 детерминированных тестов (`node --test`): 32 core-теста — разбор JSONC, проверка конфига и значений по умолчанию, сопоставление пакетов и плагинов, фактическое состояние плагинов, ключи проектов, изоляция проектов (`sameDirectory`/`sessionBelongsToProject`: чужие сессии отбрасываются до учёта), идентификаторы экспериментов, переключение плеч по токенам ИЛИ задачам, восстановление/сброс состояния v2, защита управляемого конфига, свёртка событий (задачи, субагенты, инструменты, компакции, оценки качества, флаги parallel, replay), сборка отчёта с исключениями, разбивка по моделям, уровни готовности, сводка качества, RPC-контракт, согласованность GUI-манифеста и локалей, статическая проверка, что в исходниках плагина нет сетевых вызовов, запуска процессов и `eval` (единственная зависимость — `@opencode/plugin`); 21 тест CLI/MCP-слоя (RPC-клиент против локального mock HTTP-сервера: авторизация, `location[directory]`, `{output}`, ошибки, таймаут; разбор/валидация/форматирование CLI и вывод `--json`; MCP JSON-RPC `initialize`, `ping`, уведомления, `tools/list`, `tools/call`, коды ошибок; два e2e-запуска `bin/ab-lab-mcp.mjs` по stdio); 4 теста `fs-store` (резервная `.bak`, проверка чтением, имитация сбоя посреди запасной записи и восстановление из `.bak`); 1 mock-тест GUI (гонка при переключении проекта); 1 mock-тест гонки подписки (CASE-0027: подписка стартует до первых `await` setup, первая сессия записывается, чужие сессии игнорируются).

Структура проекта, локальные скрипты установки и правила — в [CONTRIBUTING.md](CONTRIBUTING.md). Состав пакета показывает `npm pack --dry-run`; статус проверок и как их повторить — в [docs/VERIFICATION.md](docs/VERIFICATION.md).

Версионирование: единственный источник — `package.json`. После добавления раздела в `CHANGELOG.md` и изменения `version` выполните `npm run version:sync` — скрипт обновит `src/core.mjs` (`VERSION`), `gui/plugin.toml`, локальный `VERSION.txt` (если есть) и ссылки на версию в `README.md`. `npm test` сначала запускает `npm run version:check` и падает при расхождении `package.json`, `src/core.mjs`, `gui/plugin.toml`, `CHANGELOG.md` и `README.md`; `prepublishOnly` запускает `npm test` перед `npm publish`.

## Известные ограничения проверки

- **Проверено:** 59/59 детерминированных тестов (включая GUI-guard: `pad` вместо `p`, `status-info-bg` для плашки наблюдения, `feedback` в `quick`/`rating`/`settings`/`diag`, `hdr.filter(Boolean)`, отсутствие устаревшего футера «0.2.x», три вкладки `tab.overview`/`tab.result`/`tab.settings`, `statCol`/`armValue`, отсутствие старой `renderControls`, mock-тест гонки при переключении проекта; mock-тест гонки подписки (CASE-0027); тесты `fs-store` на `.bak`/восстановление и имитацию сбоя; изоляцию проектов; дельту «—», когда в одном плече нет задач); живые проверки 0.3.0 на OpenCode 2.6.6; 0.3.4 опубликована, установлена глобально и загружена в реальный профиль после `POST /api/location/reload` (`u-ab-lab 0.3.4`, `{server, rpc, gui}` active), CLI `0.3.4`, MCP stdio `ab-lab-mcp 0.3.4` с 10 инструментами; живая изоляция проектов на многопроектном профиле: новая headless-сессия в `ab-iso-check-034` записалась только в папку данных этого проекта (0 новых событий в 058/059/akits/installers/sovet/ab-trial); прогон дерева панели 0.3.4 через mock UI-хоста в Node (Обзор/Результат/Настройки, наблюдение 28/0, настроенный 3/3, offline) без null-детей и ошибок; подробный отчёт и оставшиеся ручные проверки — в [docs/VERIFICATION.md](docs/VERIFICATION.md).
- **GUI-панель:** разворачивание RPC-обёртки `{ output }` и проверка enum-свойств хоста исправлены в 0.2.1/0.2.2; в 0.3.2 несуществующий prop `p` заменён на `pad`; в 0.3.3 завершён аудит дизайна (видимая плашка наблюдения, контекстные уведомления/ошибки рядом с кнопками, убран устаревший футер загрузки, обрезка длинных подписей в узких строках, предупреждение прогресс-бара при пороге задач); в 0.3.4 панель перестроена во вкладки «Обзор / Результат / Настройки» с компактной карточкой «Итог». Визуальное подтверждение в OpenCode Desktop 2.6.6 после установки 0.3.4 — за пользователем.
- **Ещё не проверено с настоящим плагином оптимизации:** реальное переключение A↔B в обычном проекте (загрузка/выгрузка проверяемого плагина после перезаписи управляемого конфига). Пробный прогон 0.3.0 в `F:\SYSTEM_DATA_WIN11\Temp\opencode\ab-trial` оказался недействительным из-за утечки событий между проектами (в замер попала сессия из другой папки); для 0.3.4 подготовлен чистый пробный проект `F:\SYSTEM_DATA_WIN11\Temp\opencode\ab-trial-v2`. Переход в плечо B и фактическая загрузка плагина в B пока не подтверждены. Статус: IN PROGRESS / UNKNOWN. См. [docs/VERIFICATION.md](docs/VERIFICATION.md).
- Команды `/ab-status`, `/ab-report`, `/ab-rate`, `/ab-pause`, `/ab-stop` зарегистрированы плагином, но на момент выпуска не нажимались в интерактивном TUI.
- Задачи различаются по сложности и длине; отчёт — наблюдательное сравнение A/B с предупреждениями о малой выборке, разных моделях, недостоверных задачах и неоценённом качестве. Он не доказывает, что плагин помогает или мешает.
- Поддерживается только plugin API OpenCode V2 (плагины V1 не подходят). Используются внутренние имена событий OpenCode 2.5.x/2.6.x (`session.execution.*`, `session.step.*`, `session.inbox.enqueued`); в будущих выпусках OpenCode они могут измениться, отдельного индикатора совместимости событий пока нет (в статусе есть `lastEventAt` и бейдж фактических плагинов).
- У `events.jsonl` пока нет автоматического лимита размера и ротации; журнал целиком читается и разбирается при старте. Для долгих экспериментов архивируйте/ротируйте его вручную при остановленном плагине или начинайте новую папку проекта. Время запуска на журнале в 10 000 задач в OpenCode не измерялось (UNKNOWN).
- Межпроцессной блокировки нет: во время эксперимента запускайте один экземпляр OpenCode на проект; два процесса могут перезаписать `state.json` или управляемый конфиг друг друга.
- Последовательные блоки A/B не парные по одинаковым задачам. В отчёте уже есть медианы токенов/свежих токенов/задержки, но нет p95, доверительных интервалов, парных экспериментов и стоимости успешно выполненной задачи; экономия токенов сама по себе не доказывает пользу.
- Runtime-зависимость объявлена как `@opencode/plugin: ^2.5.0` (проверено на OpenCode 2.6.6); матрица проверенных версий пока не ведётся.

## Участие, лицензия, благодарности

- **Как помочь:** [CONTRIBUTING.md](CONTRIBUTING.md); сообщения об ошибках и идеи — через GitHub Issues. Соблюдайте [Code of Conduct](CODE_OF_CONDUCT.md).
- **Разработка с помощью ИИ:** **DeepSeek V4.1 Flash 1214 (Max)** (`deepseek-v4.1-flash`, reasoning effort `max`) — см. [CREDITS.md](CREDITS.md).
- **Лицензия:** [MIT](LICENSE). Сопровождающий: [@sunpole](https://github.com/sunpole).
- **Безопасность:** [SECURITY.md](SECURITY.md). Чек-лист релиза: [PUBLISHING.md](PUBLISHING.md).
- **Пакет опубликован в npm:** версия 0.3.4 — текущий `latest`; 0.3.5 подготовлена в локальной ветке и ждёт публикации.
- Версии: единственный источник — `package.json`; `npm run version:sync` обновляет `src/core.mjs`, `VERSION.txt` и ссылки в README, `npm test` проверяет согласованность (подробнее — в [CONTRIBUTING.md](CONTRIBUTING.md)).
