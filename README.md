# AB Lab

**An unofficial server plugin for OpenCode V2** (`opencode-ab-lab`) — automatically compares work without optimization plugins (arm A) and with them (arm B) during normal use, stores local logs, and writes an AI-readable report. The plugin runs in the OpenCode server that serves OpenCode Desktop; the OpenCode CLI connected to that server loads it as well. OpenCode and OpenCode Desktop are developed by the OpenCode team ([opencode.ai](https://opencode.ai)); this plugin is not affiliated with or endorsed by the OpenCode team.

**Status:** public repository, version 0.1.1, MIT License. Published on npm as [`opencode-ab-lab@0.1.1`](https://www.npmjs.com/package/opencode-ab-lab). Automated tests: 20/20 pass (`npm test`). Live event capture and report generation were verified with a headless OpenCode session; a full arm switch A↔B with a real optimization plugin and the `/ab-status` / `/ab-report` commands in the interactive TUI are not yet verified (see Known validation limits).

## Quick start

### 1. Install from npm or GitHub

Requires OpenCode 2.6.6+ and its bundled CLI (server plugin API 2.5+):

```sh
opencode plugin add opencode-ab-lab@0.1.1     # from npm
opencode plugin add github:sunpole/opencode-ab-lab   # or directly from GitHub
```

To pin a GitHub release: `opencode plugin add github:sunpole/opencode-ab-lab#v0.1.1`.

Check that the plugin is active: `opencode plugin list` should show `u-ab-lab`. OpenCode reloads plugins automatically; use `/reload` or `opencode service restart` if needed.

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

The script copies the whole package (`package.json`, `src/`, `examples/`, `README.md`, `CHANGELOG.md`, `LICENSE`, `CREDITS.md`, `CONTRIBUTING.md`) to `~/.config/opencode/plugins/opencode-ab-lab` (`%USERPROFILE%\.config\opencode\plugins\opencode-ab-lab` on Windows), where OpenCode discovers plugin package folders automatically. Re-running replaces the installed copy cleanly. Remove it with `-Uninstall` (PowerShell) or `--uninstall` (sh). If you previously added the plugin via `opencode plugin add` or a path in `plugins`, remove that entry first so the plugin is not loaded twice.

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

## Features

- **Automatic A/B arms:** A = without tested plugins, B = with `testedPlugins` from `.opencode/ab-lab.jsonc`. Each new root session gets the current arm; tokens of every step (including subagents) accumulate in a block counter. Before a new root session starts, if the counter has reached `blockTokens` (default 150,000), the arm flips A↔B and the managed project config is rewritten. The current session never switches arms mid-run.
- **Managed project config:** only `<project>/.opencode/opencode.jsonc` carrying the `AB-LAB MANAGED FILE (opencode-ab-lab)` marker (arm A → `"plugins": []`, arm B → the tested plugins list). A foreign project config is never overwritten: the plugin falls back to observe-only and reports a warning.
- **Observe-only by default:** without `.opencode/ab-lab.jsonc` (or with an empty `testedPlugins`) nothing is switched and no project files are written; the plugin only collects a baseline (arm A).
- **Per-task and per-session metrics:** `input`, `output`, `reasoning`, `cache.read`, `cache.write`, cost, latency, steps, subagent steps and tokens, tool calls and output size, tool/step errors, compactions, auxiliary usage (titles/compaction).
- **Arm check:** at the first prompt of a session the plugin compares the assigned arm with the plugins actually active (`ctx.plugin.list()`) and flags a mismatch in the report.
- **AI-readable report:** `report.md` with per-arm summary, B−A delta, per-task table, warnings, and a ready-to-copy analysis prompt; plus `report.json`, `tasks.jsonl`, `sessions.jsonl`, `events.jsonl`, `state.json`.
- **Commands:** `/ab-status` (arm, block progress, counts, data path) and `/ab-report` (rebuild the report and print a short summary).
- **Privacy and safety:** zero network calls, one runtime dependency (`@opencode/plugin`), no answer text or tool content stored, prompt previews limited to `promptPreviewChars` (default 60, `0` disables them).
- **Survives reloads and restarts:** state and tasks are rebuilt from the append-only `events.jsonl`.

## Requirements

- OpenCode V2 with the server plugin API 2.5+ (verified with OpenCode CLI 2.5.1 against the 2.6.6 server, and GitHub install with the Desktop-bundled CLI 2.6.6).
- Windows, macOS, or Linux. Node.js 20+ is needed only to run the tests and `npm pack`.
- A tested optimization plugin is optional and chosen by you; AB Lab does not install plugins.

## Usage and configuration

Create `<project>/.opencode/ab-lab.jsonc` (see `examples/ab-lab.example.jsonc`):

```jsonc
{
  // Tested optimization plugins for arm B (with version). Do NOT install them globally.
  "testedPlugins": ["@tarquinen/opencode-dcp@3.2.2"],
  "blockTokens": 150000,
  "startArm": "A"
}
```

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Disable the plugin in this project |
| `testedPlugins` | `[]` | Optimization plugins for arm B (package specs with versions). Empty = observe only |
| `blockTokens` | `150000` | Arm switch threshold in tokens (minimum 1000) |
| `startArm` | `"A"` | First arm (`"A"` or `"B"`) |
| `manageProjectConfig` | `true` | Manage `<project>/.opencode/opencode.jsonc` |
| `promptPreviewChars` | `60` | Characters of the user prompt kept in logs/report (`0` = none) |

Work as usual, one task per new session. The first sessions run in arm A; once the block counter reaches `blockTokens`, the next new session runs in arm B, then A again, and so on.

### Where data lives

`%LOCALAPPDATA%\opencode\opencode-ab-lab\projects\<project-key>\` on Windows; `$XDG_STATE_HOME/opencode/opencode-ab-lab/projects/<project-key>/` (default `~/.local/state/...`) elsewhere; override with `OPENCODE_AB_LAB_DIR`.

| File | Purpose |
|---|---|
| `report.md` | Per-arm summary, B−A delta, tasks, warnings, ready-to-copy AI analysis prompt |
| `report.json` | The same figures in machine-readable form |
| `tasks.jsonl` | One row per finished task (user prompt → end of turn) |
| `sessions.jsonl` | One row per known root session |
| `events.jsonl` | Append-only event log; state is rebuilt from it after restarts |
| `state.json` | Current arm, block index, tokens in the block, switch count |

### Understanding the result

1. Open `report.md` or run `/ab-report`.
2. Check section 1 (warnings): too little data, arm/plugin mismatch, mixed models, project-config conflict.
3. Copy the whole report and send it to an AI with the prompt from section 4 — or ask OpenCode: “Read `report.md` and analyze it using the prompt in section 4”.
4. Rule of thumb: at least 3 tasks per arm for a preliminary look, 10+ similar tasks for confidence. Tasks in normal work differ, so the report shows correlation, not proof.

### Rules for a clean measurement

- Do not install tested plugins globally — list them only in `testedPlugins`.
- One task per new session; do not continue a session across an arm switch (a session keeps the arm it was created with, and a mismatch is flagged in the report).
- If the project already has its own `.opencode/opencode.jsonc`, automatic switching is not applied (foreign file). Remove or rename it for the experiment, or set `manageProjectConfig: false`.
- After a switch OpenCode reloads plugins — this is expected and happens between tasks.

## Development and tests

Requirements: Node.js 20+. There is no build step: `src/index.ts` is loaded directly by the OpenCode server and imports pure logic from `src/core.mjs`.

```sh
git clone https://github.com/sunpole/opencode-ab-lab.git
cd opencode-ab-lab
npm test
```

`npm test` runs 20 deterministic tests (`node --test`): JSONC parsing, config validation, package/plugin matching, project keys, arm rotation, managed-config guard, the event reducer (tasks, subagents, tools, compactions, replay), report aggregation and warnings, and a static guard that the plugin source contains no network calls, process spawning, or `eval`, with `@opencode/plugin` as the only dependency.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the project layout, local install helpers, and guidelines. `npm pack --dry-run` shows the package contents.

Versioning: `package.json` is the single source of truth. After adding a `CHANGELOG.md` section and changing `version`, run `npm run version:sync` — it updates `src/core.mjs` (`VERSION`), the local `VERSION.txt` (if present) and the version references in this README. `npm test` runs `npm run version:check` first and fails if `package.json`, `src/core.mjs`, `CHANGELOG.md`, and `README.md` disagree; `prepublishOnly` runs `npm test` before `npm publish`.

## Known validation limits

- **Verified:** unit/logic tests 20/20; plugin load in OpenCode (`opencode plugin list`); a live headless `opencode run` captured `session.created`, `prompt`, `step`, `session.final` and produced `tasks.jsonl`, `report.md`, and `report.json`; GitHub install via the Desktop-bundled CLI 2.6.6 in an isolated profile; local install scripts on a temporary `XDG_CONFIG_HOME`.
- **Not verified yet against a real optimization plugin:** an actual A↔B switch in a normal project (tested plugin loading/unloading after the managed config rewrite). Status: UNKNOWN.
- `/ab-status` and `/ab-report` are registered by the plugin but were not exercised interactively in the TUI at release time.
- Tasks differ in complexity and length; the report is an observational A/B comparison and includes warnings for small samples, mixed models, and arm mismatches.
- Only the OpenCode V2 server plugin API is supported (V1 plugins are not). Internal OpenCode 2.5.x/2.6.x event names are used (`session.execution.*`, `session.step.*`, `session.inbox.enqueued`); future OpenCode releases may change them.

## Contributing, credits, license

- **Contributing:** see [CONTRIBUTING.md](CONTRIBUTING.md); bug reports and feature ideas are welcome via GitHub Issues. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).
- **AI-assisted development:** this plugin was developed with the help of **DeepSeek V4.1 Flash 1214 (Max)** (`deepseek-v4.1-flash`, reasoning effort `max`). See [CREDITS.md](CREDITS.md).
- **License:** [MIT](LICENSE). Maintainer: [@sunpole](https://github.com/sunpole).
- **Security:** see [SECURITY.md](SECURITY.md). Release checklist: [PUBLISHING.md](PUBLISHING.md).

---

# AB Lab (русский)

**Неофициальный серверный плагин для OpenCode V2** (`opencode-ab-lab`) — во время обычной работы автоматически сравнивает режим без плагинов оптимизации (плечо A) и с ними (плечо B), пишет локальные логи и простой отчёт для ИИ-анализа. Плагин работает в сервере OpenCode, который обслуживает OpenCode Desktop; CLI OpenCode, подключённый к этому серверу, тоже его загружает. OpenCode и OpenCode Desktop развивает команда OpenCode ([opencode.ai](https://opencode.ai)); это неофициальный общественный плагин, не связанный с командой OpenCode и не одобренный ею.

**Состояние:** публичный репозиторий, версия 0.1.1, лицензия MIT. Пакет опубликован в npm: [`opencode-ab-lab@0.1.1`](https://www.npmjs.com/package/opencode-ab-lab). Автотесты: 20/20 проходят (`npm test`). Приём событий и сборка отчёта проверены живым headless-сеансом OpenCode; полное переключение плеч A↔B с настоящим плагином оптимизации и команды `/ab-status` / `/ab-report` в интерактивном TUI ещё не проверялись (см. «Известные ограничения проверки»).

## Быстрая установка

### 1. Из npm или GitHub

Нужен OpenCode 2.6.6+ и его встроенный CLI (серверный plugin API 2.5+):

```sh
opencode plugin add opencode-ab-lab@0.1.1     # из npm
opencode plugin add github:sunpole/opencode-ab-lab   # или напрямую с GitHub
```

Закрепить версию: `opencode plugin add github:sunpole/opencode-ab-lab#v0.1.1`.

Проверьте, что плагин активен: `opencode plugin list` должен показать `u-ab-lab`. OpenCode перезагружает плагины автоматически; при необходимости используйте `/reload` или `opencode service restart`.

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

Скрипт копирует **весь пакет** (`package.json`, `src/`, `examples/`, `README.md`, `CHANGELOG.md`, `LICENSE`, `CREDITS.md`, `CONTRIBUTING.md`) в `~/.config/opencode/plugins/opencode-ab-lab` (в Windows — `%USERPROFILE%\.config\opencode\plugins\opencode-ab-lab`), откуда OpenCode подхватывает папки-плагины автоматически. Повторный запуск заменяет установленную копию начисто. Удаление: `-Uninstall` (PowerShell) или `--uninstall` (sh). Если плагин уже был добавлен через `opencode plugin add` или путь в `plugins`, сначала уберите ту запись, чтобы плагин не загружался дважды.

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

## Возможности

- **Автоматические плечи A/B:** A — без проверяемых плагинов, B — с `testedPlugins` из `.opencode/ab-lab.jsonc`. Каждая новая корневая сессия получает текущее плечо; токены каждого шага (включая субагентов) прибавляются к счётчику блока. Перед началом новой корневой сессии, если счётчик достиг `blockTokens` (по умолчанию 150 000), плечо переключается A↔B и управляемый проектный конфиг переписывается. Текущая сессия плечо посреди работы не меняет.
- **Управляемый проектный конфиг:** только `<проект>/.opencode/opencode.jsonc` с меткой `AB-LAB MANAGED FILE (opencode-ab-lab)` (плечо A → `"plugins": []`, плечо B → список проверяемых плагинов). Чужой проектный конфиг не перезаписывается: плагин переходит в режим наблюдения и пишет предупреждение в отчёт.
- **По умолчанию — только наблюдение:** без `.opencode/ab-lab.jsonc` (или с пустым `testedPlugins`) плечи не переключаются и файлы проекта не изменяются; плагин собирает базовый замер (плечо A).
- **Метрики по задачам и сессиям:** `input`, `output`, `reasoning`, `cache.read`, `cache.write`, стоимость, задержки, шаги, шаги и токены субагентов, вызовы инструментов и размер их вывода, ошибки шагов и инструментов, компакции, aux-расходы (заголовок/компакция).
- **Сверка плеча:** на первом запросе сессии плагин сравнивает назначенное плечо с фактически активными плагинами (`ctx.plugin.list()`) и помечает несовпадение в отчёте.
- **Отчёт для ИИ:** `report.md` со сводкой по плечам, разницей B−A, таблицей задач, предупреждениями и готовым запросом для ИИ-анализа; плюс `report.json`, `tasks.jsonl`, `sessions.jsonl`, `events.jsonl`, `state.json`.
- **Команды:** `/ab-status` (плечо, прогресс блока, число замеров, путь к данным) и `/ab-report` (пересобрать отчёт и показать краткий итог).
- **Приватность и безопасность:** ноль сетевых вызовов, одна runtime-зависимость (`@opencode/plugin`), тексты ответов и содержимое инструментов не сохраняются, от запроса пользователя — только `promptPreviewChars` символов (по умолчанию 60, `0` — отключить).
- **Устойчивость к перезагрузкам:** состояние и задачи восстанавливаются из журнала `events.jsonl`.

## Требования

- OpenCode V2 с серверным plugin API 2.5+ (проверено: CLI OpenCode 2.5.1 с сервером 2.6.6 и установка из GitHub через встроенный CLI 2.6.6 из OpenCode Desktop).
- Windows, macOS или Linux. Node.js 20+ нужен только для тестов и `npm pack`.
- Проверяемый плагин оптимизации — на ваш выбор и не обязателен; AB Lab сам плагины не устанавливает.

## Использование и настройка

Создайте `<проект>/.opencode/ab-lab.jsonc` (пример — `examples/ab-lab.example.jsonc`):

```jsonc
{
  // Проверяемые плагины оптимизации для плеча B (с версией). Глобально их ставить НЕ нужно.
  "testedPlugins": ["@tarquinen/opencode-dcp@3.2.2"],
  "blockTokens": 150000,
  "startArm": "A"
}
```

| Ключ | По умолчанию | Смысл |
|---|---|---|
| `enabled` | `true` | Выключить плагин в этом проекте |
| `testedPlugins` | `[]` | Плагины оптимизации для плеча B (пакет с версией). Пусто — только наблюдение |
| `blockTokens` | `150000` | Порог переключения плеча в токенах (минимум 1000) |
| `startArm` | `"A"` | Первое плечо (`"A"` или `"B"`) |
| `manageProjectConfig` | `true` | Управлять `<проект>/.opencode/opencode.jsonc` |
| `promptPreviewChars` | `60` | Сколько символов запроса хранить в логах/отчёте (`0` — не хранить) |

Работайте как обычно: одна задача — новая сессия. Первые сессии идут в плече A; когда счётчик блока достигнет `blockTokens`, следующая новая сессия пойдёт в плече B, затем снова A и так далее.

### Где лежат данные

`%LOCALAPPDATA%\opencode\opencode-ab-lab\projects\<ключ-проекта>\` в Windows; в остальных системах — `$XDG_STATE_HOME/opencode/opencode-ab-lab/projects/<ключ-проекта>/` (по умолчанию `~/.local/state/...`); переопределяется переменной `OPENCODE_AB_LAB_DIR`.

| Файл | Назначение |
|---|---|
| `report.md` | Сводка по плечам, разница B−A, задачи, предупреждения, готовый запрос для ИИ-анализа |
| `report.json` | Те же цифры машинно |
| `tasks.jsonl` | По строке на завершённую задачу (запрос пользователя → конец хода) |
| `sessions.jsonl` | По строке на известную корневую сессию |
| `events.jsonl` | Журнал событий; по нему состояние восстанавливается после перезапуска |
| `state.json` | Текущее плечо, номер блока, токены в блоке, число переключений |

### Как понять результат

1. Откройте `report.md` или выполните `/ab-report`.
2. Проверьте раздел 1 (предупреждения): мало данных, несовпадение плеча и плагинов, разные модели, конфликт конфига.
3. Скопируйте отчёт целиком и отправьте ИИ текст из раздела 4 — или напишите в OpenCode: «Прочитай `report.md` и проанализируй по запросу из раздела 4».
4. Ориентир: для предварительного взгляда нужно хотя бы по 3 задачи на плечо, для уверенности — по 10+ однотипных задач. Задачи в обычной работе разные, поэтому отчёт показывает корреляцию, а не строгое доказательство.

### Правила честного замера

- Не устанавливайте проверяемые плагины глобально — только указывайте их в `testedPlugins`.
- Одна задача — новая сессия; не продолжайте сессию после смены плеча (сессия остаётся в том плече, в котором создана, а несовпадение попадёт в предупреждения отчёта).
- Если в проекте уже есть свой `.opencode/opencode.jsonc`, автоматическое переключение не сработает (чужой файл). Уберите/переименуйте его на время замера или задайте `manageProjectConfig: false`.
- После переключения OpenCode перезагружает плагины — это ожидаемо и происходит между задачами.

## Разработка и тесты

Нужен Node.js 20+. Шага сборки нет: `src/index.ts` загружается сервером OpenCode напрямую и импортирует чистую логику из `src/core.mjs`.

```sh
git clone https://github.com/sunpole/opencode-ab-lab.git
cd opencode-ab-lab
npm test
```

`npm test` запускает 20 детерминированных тестов (`node --test`): разбор JSONC, проверка конфига, сопоставление пакетов и плагинов, ключи проектов, переключение плеч, защита управляемого конфига, свёртка событий (задачи, субагенты, инструменты, компакции, replay), сборка отчёта и предупреждения, а также статическая проверка, что в исходниках плагина нет сетевых вызовов, запуска процессов и `eval`, а единственная зависимость — `@opencode/plugin`.

Структура проекта, локальные скрипты установки и правила — в [CONTRIBUTING.md](CONTRIBUTING.md). Состав пакета показывает `npm pack --dry-run`.

Версионирование: единственный источник — `package.json`. После добавления раздела в `CHANGELOG.md` и изменения `version` выполните `npm run version:sync` — скрипт обновит `src/core.mjs` (`VERSION`), локальный `VERSION.txt` (если есть) и ссылки на версию в `README.md`. `npm test` сначала запускает `npm run version:check` и падает при расхождении `package.json`, `src/core.mjs`, `CHANGELOG.md` и `README.md`; `prepublishOnly` запускает `npm test` перед `npm publish`.

## Известные ограничения проверки

- **Проверено:** тесты логики 20/20; загрузка плагина в OpenCode (`opencode plugin list`); живой headless-прогон `opencode run` записал `session.created`, `prompt`, `step`, `session.final` и создал `tasks.jsonl`, `report.md`, `report.json`; установка из GitHub через встроенный CLI 2.6.6 из OpenCode Desktop в изолированном профиле; локальные скрипты установки на временном `XDG_CONFIG_HOME`.
- **Ещё не проверено с настоящим плагином оптимизации:** реальное переключение A↔B в обычном проекте (загрузка/выгрузка проверяемого плагина после перезаписи управляемого конфига). Статус: UNKNOWN.
- Команды `/ab-status` и `/ab-report` зарегистрированы плагином, но на момент выпуска не нажимались в интерактивном TUI.
- Задачи различаются по сложности и длине; отчёт — наблюдательное сравнение A/B с предупреждениями о малой выборке, разных моделях и несовпадении плеча.
- Поддерживается только серверный plugin API OpenCode V2 (плагины V1 не подходят). Используются внутренние имена событий OpenCode 2.5.x/2.6.x (`session.execution.*`, `session.step.*`, `session.inbox.enqueued`); в будущих выпусках OpenCode они могут измениться.

## Участие, лицензия, благодарности

- **Как помочь:** [CONTRIBUTING.md](CONTRIBUTING.md); сообщения об ошибках и идеи — через GitHub Issues. Соблюдайте [Code of Conduct](CODE_OF_CONDUCT.md).
- **Разработка с помощью ИИ:** **DeepSeek V4.1 Flash 1214 (Max)** (`deepseek-v4.1-flash`, reasoning effort `max`) — см. [CREDITS.md](CREDITS.md).
- **Лицензия:** [MIT](LICENSE). Сопровождающий: [@sunpole](https://github.com/sunpole).
- **Безопасность:** [SECURITY.md](SECURITY.md). Чек-лист релиза: [PUBLISHING.md](PUBLISHING.md).
- Версии: единственный источник — `package.json`; `npm run version:sync` обновляет `src/core.mjs`, `VERSION.txt` и ссылки в README, `npm test` проверяет согласованность (подробнее — в [CONTRIBUTING.md](CONTRIBUTING.md)).
