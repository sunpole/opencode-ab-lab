# AB Lab — проверка и тесты (0.3.5–0.4.2)

Дата проверки: 22.12.2026 (МСК), дополнено 28.12.2026 (0.4.1–0.4.2). Версия `0.3.5` опубликована в npm 22.12.2026; раздел 10 дополняет проверки живым лабораторным smoke-тестом; раздел 11 — проверки и релиз 0.4.1; раздел 12 — проверки и релиз 0.4.2 (кнопки A/B в шапке панели рядом с вкладками).

## Обновление 0.3.5 (разбор `gpt_004`; опубликовано)

- `src/fs-store.mjs`: `writeAtomic` при отказе `rename` сохраняет предыдущее содержимое в `.bak`, затем пишет напрямую и проверяет результат чтением; `writeFileWithBackup` используется для `state.json` (`.bak` + проверка чтением); при повреждённом `state.json` запуск восстанавливает состояние из `state.json.bak` (`readJsonFileWithBackup`).
- `gui/init.js`: при смене проекта (`Sessions.RoutedChanged`) увеличиваются `routeEpoch`/`actionSeq`; ответ действия, начатого в прошлом проекте, не применяется к панели нового и не запускает запросы к старому проекту.
- README (EN/RU): обновлены 59/59 тестов и ограничения (журнал `events.jsonl` без ротации/лимита, нет межпроцессной блокировки, последовательные блоки не парные, медиана уже есть, p95/CI/стоимость успешной задачи не считаются, внутренние события OpenCode, диапазон `@opencode/plugin ^2.5.0`).
- Проверки 22.12.2026: `npm test` — 59/59 PASS (32 core + 21 CLI/MCP + 4 fs-store + 1 GUI race + 1 subscription race); `node --check src/index.ts`, `node --check gui/init.js`, `node --check src/fs-store.mjs` — OK; `npm run version:check` — `0.3.5`; `npm pack --dry-run`; mock-plugin probe: состояние сохраняется с `.bak`, после порчи `state.json` восстанавливается из `.bak` (arm/block/switches), при отказе `rename` сохраняется `.bak` и проверяется запись. Новый GUI-тест на 0.3.4 падает (панель проекта B затирается данными A), после правки проходит. Новый тест `test/subscription-race.test.mjs` (CASE-0027) проверяет, что `ctx.event.subscribe` вызывается до первых `await` setup, первая корневая сессия и события после setup записываются, а сессия чужого проекта игнорируется; на `main`/0.3.4 тест падает, после правки — PASS. Живой OpenCode Desktop (включая первый запуск после boot location) и реальный A/B-прогон для 0.3.5 не выполнялись (UNKNOWN).

Окружение: Windows 11, Node.js v26.14.0, OpenCode 2.6.6 (CLI + сервис OpenCode Desktop на `http://127.0.0.1:28894`). Живые проверки 0.3.0 выполнены на опубликованном `opencode-ab-lab@0.3.0`; `0.3.3` опубликована, установлена глобально и загружена в реальный профиль через `POST /api/location/reload`; `0.3.4` (вкладки «Обзор / Результат / Настройки») проверена автотестами и mock-рендером UI-дерева, живая проверка 0.3.4 — после публикации (см. разделы 5–6). Тег `v0.3.1` в npm не публиковался (его заменил `0.3.4`, включающий те же исправления плюс вёрстку GUI).

Этот документ фиксирует, **что именно проверено, каким способом и с каким результатом**, что нашли живые проверки 0.3.0 и что осталось ручной проверке. Все живые проверки в этом проходе были **read-only** по отношению к реальному профилю: `status`, `report`, `config get`, заведомо некорректные запросы и проверки ошибок. Команды, меняющие состояние, проверялись на mock RPC-сервере (автотесты) и не запускались на реальных проектах.

## 0. Главное: что нашли живые проверки 0.3.0

**Критичная ошибка изоляции проектов (исправлена в 0.3.1).** OpenCode V2 рассылает события сессий **всем** загруженным экземплярам плагина (по одному на каждую открытую папку). В 0.3.0 `session.created` не фильтровался по проекту, поэтому каждый экземпляр AB Lab записывал сессии из других открытых проектов в свой блок и мог переключить плечо из-за чужой активности.

Доказательства из живых данных 0.3.0:

- сессия `ses_d646b1a5cffdF4SVHH9hDuLmQL` (папка `E:\!CODE_CLUB\2024\SOVET`) одновременно попала в `events.jsonl`/`report.json` пяти папок данных: `058_opencode-go-usage-pin`, `akits`, `installers`, `sovet` и `ab-trial-88ea40b42b`;
- в `ab-trial` (проект `F:\...\ab-trial`) эта чужая задача закрыла блок (`1 / 1 задач`, `2 713 487` токенов, `arm A`), хотя в самом `ab-trial` не было ни одной сессии; в `report.json` было `tasksTotalInExperiment: 1`, `tasksIncluded: 0`, `tasksExcluded: все 0` — задача «пропадала» из-за правила сопоставимых моделей;
- в папках `058`, `akits`, `installers` накопились одинаковые задачи из `C:\Users\akits`, `uvault-card-*`, `058` и `SOVET` — то есть данные 0.3.0 в многопроектном профиле загрязнены.

**Исправление в 0.3.1:**

- в `src/core.mjs` добавлены `sameDirectory` и `sessionBelongsToProject`: сравнение путей с учётом слэшей, хвостового слэша и регистра Windows-путей (диск/UNC); для POSIX регистр учитывается;
- в `src/index.ts` корневые `session.created` отбрасываются, если `location.directory` (или `data.directory`) не совпадает с папкой проекта; субагентские `session.created` без известного родителя игнорируются;
- в шапке `report.md` задачи вне основной сводки из-за несопоставимых моделей теперь явно учитываются: «вне сводки из-за несопоставимых моделей N»;
- в `ab-lab status` — человекочитаемые подписи состояний проектного конфига `no-tested-plugins` и `error`.

**Важно для пользователей 0.3.0:** данные, собранные 0.3.0 в профиле с несколькими открытыми проектами, следует считать загрязнёнными. Для чистого замера начните новый проект (новую папку данных). Пробный проект `ab-trial` оставлен как есть (историческое свидетельство), для нового прогона подготовлен `F:\SYSTEM_DATA_WIN11\Temp\opencode\ab-trial-v2`.

**Вёрстка GUI (исправлено в 0.3.2/0.3.4 по скриншоту из OpenCode Desktop).** В `gui/init.js` использовался несуществующий prop `p` (padding) вместо `pad` из контракта `1.22` (`UiLayoutProps`: `pad`, `px`, `py`, `pt/pr/pb/pl`; ключа `p` нет). Хост OpenCode игнорирует неизвестные ключи, поэтому карточки (`surface-1`) и корень панели оставались без внутренних отступов: заголовок «Результат» и подписи прилипали к левому краю карточки, а числовые колонки (`B`, `B−A`) упирались в правый край — визуально «съезжала» вся таблица результата. Исправлены все 8 мест: карточки (`pad: 10`), предупреждающие блоки (`pad: 8`), корень панели (`pad: 12`). В GUI-тест добавлена регрессия: в `gui/init.js` не должно быть `p:` и должны быть `pad: 10` / `pad: 12`. Визуальное подтверждение в Desktop — после установки 0.3.4.

**Аудит всего дизайна GUI (0.3.4).** Дополнительно к `pad` найдено и исправлено:

- плашка observe-only использовала `fill: "surface-1"` (фон самой карточки) — с включёнными отступами она стала бы невидимой, но сдвигала текст на 8px; теперь `fill: "status-info-bg"`;
- уведомления и ошибки действий (`notice.*`, `error.action`) показывались только в карточке «Настройки эксперимента», даже если нажать «Пауза», «Остановить» или оценку в других карточках; добавлен `actionCard`, и сообщение выводится в той карточке, где нажали кнопку (`feedback("settings"|"controls"|"result")`);
- в футере загрузки/офлайна был зашит устаревший текст «AB Lab 0.2.x · contract 1.22 · RPC u-ab-lab» — заменён на «AB Lab · contract 1.22 · RPC u-ab-lab»;
- в строке заголовка панели могли передаваться `null`-дети (условные badge/iconButton) — теперь `hdr.filter(Boolean)`;
- гибкие подписи в строках (фактическое состояние плагинов, эксперимент, токены блока, заголовок таблицы) получили `truncate: true`, чтобы в узкой панели / мобильном drawer не выталкивать numeric-колонки;
- прогресс-бар блока становится `warning` не только при достижении порога токенов, но и при достижении порога задач (`tasksPct >= 100`).

**Ложная дельта −100% (0.3.4).** На том же скриншоте в режиме наблюдения (плечо B не настроено) таблица показывала `B = 0` и зелёные `B−A = −100,0%` для токенов и свежих токенов — как будто плагин экономит 100%, хотя сравнения ещё нет. Теперь `buildReport` возвращает `delta` и дельты по моделям «—», пока задачи есть не в обоих плечах (`A.tasks > 0 && B.tasks > 0`), и в `report.md` ячейки B−A тоже «—». Это закрыто тестом: при задачах только в плече A `summary.delta.avgTokensPerTask === "—"`, в markdown-таблице прочерк.

**Редизайн GUI (0.3.4).** По отзыву к скриншоту 0.3.3 («результат уезжает, не хватает быстрой информативности, много текста, перегруженность, сложно ориентироваться») панель разбита на три вкладки `ui.tabs`: **Обзор** (по умолчанию), **Результат**, **Настройки**. В «Обзоре»: компактный статус (следующее плечо, статус сбора, эксперимент, плагины B, бейдж фактического состояния), прогресс блока, быстрые кнопки (Пауза/Продолжить, Пересобрать, Остановить с подтверждением, Запустить) и карточка «Итог» (готовность + подсказка ≥N задач на плечо, три ключевые цифры: Задач A/B, Токенов/задачу A→B, B−A; строка предупреждений со ссылкой на «Результат»; оценка Хорошо/Плохо). В «Результате» — полная таблица, модели, исключения, предупреждения, копирование отчёта, папка данных и `report.md`. В «Настройках» — плагины B, размеры блока, стартовое плечо, сохранить/сбросить и сворачиваемая «Диагностика». Убраны дублирующий подзаголовок, длинные пояснения и подсказка под кнопкой копирования; тексты en/ru сокращены. Пустые значения плеча показываются как «—», а не `0`; уведомления/ошибки привязаны к месту нажатия (`feedback("quick"|"rating"|"settings"|"diag")`). Дерево панели прогнано через mock UI-хоста в Node (Обзор/Результат/Настройки × observe-only 28/0, настроенный 3/3, offline): ошибок и null-детей нет.

## Сводка

| Проверка | Статус | Результат / доказательство |
|---|---|---|
| `npm test` (версия + автотесты 0.3.4) | **PASS** | 53/53: 32 core-теста + 21 тест CLI/MCP/RPC/форматирования/документации |
| `npm run version:check` | **PASS** | `0.3.4`: `package.json` = `src/core.mjs` = `gui/plugin.toml` = `CHANGELOG.md` = `README.md` = `VERSION.txt` |
| Mock-рендер UI-дерева 0.3.4 (Node) | **PASS** | Обзор/Результат/Настройки для observe-only 28/0, configured 3/3, offline: ошибок и null-детей нет |
| Синтаксис `bin/**` (`node --check`) | **PASS** | 7/7 файлов без ошибок |
| `npm pack --dry-run` | **PASS** | 25 файлов, tarball 101 032 Б (~101 КБ), распаковано ~375 КБ |
| Загрузка плагина в OpenCode 2.6.6 | **PASS** (0.3.0, 0.3.3, 0.3.4) | 0.3.4 после `POST /api/location/reload`: `opencode plugin list`: `u-ab-lab 0.3.4 opencode-ab-lab@0.3.4`; `/api/plugin`: `features {server, rpc, gui}`, `state active`; лог `loading plugin id=opencode-ab-lab@0.3.4` |
| RPC по HTTP на живом сервере (read-only) | **PASS** | `status`, `report`; ошибки 400/401/404 в ожидаемом формате, CLI-подсказки срабатывают |
| CLI `ab-lab` на живом сервере | **PASS** | `--version` → `0.3.4`; `status --project 058` → `AB Lab v0.3.4`; `status --project ab-iso-check-034` → v0.3.4, задач A=1/B=0; `report --json` → v0.3.4; ошибки валидации/неизвестной команды/недоступного сервера — код 1 и понятный текст |
| CLI: изменяющие команды на живом сервере | **UNKNOWN** | `config set`, `pause/resume`, `start/stop`, `switch-arm`, `rate` не запускались на реальном профиле; покрыты mock-тестами и MCP e2e |
| MCP в OpenCode (зарегистрированный сервер) | **PASS** | лог: `mcp connected server=ab-lab tools=10`; вызовы `ab_lab_status` для `ab-trial` и проекта 058 вернули корректный JSON |
| MCP `bin/ab-lab-mcp.mjs` напрямую по stdio | **PASS** | 0.3.4: `initialize` → `serverInfo {name: "ab-lab-mcp", version: "0.3.4"}`; `tools/list` → 10 инструментов; `ab_lab_status`/`report`/`config_get` для 058 → валидный JSON (`version 0.3.4`); `stderr` пуст, exit 0 |
| Изоляция проектов (живая проверка 0.3.4) | **PASS** | новая корневая сессия `ses_d6308854affe7ylYReGomjz3I5` в `ab-iso-check-034` записана только в `ab-iso-check-034-3f06fa2c7e` (`events.jsonl`, `sessions.jsonl`, `tasks.jsonl`); в 058/059/akits/installers/sovet/ab-trial после reload — 0 новых событий (см. раздел 6) |
| GUI: отступы карточек/панели (`pad` вместо `p`) | **PASS** (тест) / **PENDING** (визуально) | регрессия в GUI-тесте; визуально в Desktop — после установки 0.3.4 (скриншот «Результат» показывает ровные колонки и отступы) |
| GUI: аудит дизайна (плашка observe-only, `feedback`, футер, `truncate`, прогресс) | **PASS** (тест) / **PENDING** (визуально) | статические регрессии в GUI-тесте; визуально — после установки 0.3.4 |
| Отчёт: дельта B−A «—» при пустом одном плече | **PASS** (тест) | `summary.delta` и markdown-таблица не показывают ложные −100% |
| GUI: mock-хост Desktop | **PASS** (0.2.2, перенесено) | проверка с реальной обёрткой `{ output }` и валидацией enum-свойств (`textAlign: "end"`); код GUI в 0.3.0/0.3.1 не менялся |
| GUI: визуально в OpenCode Desktop 2.6.6 | **UNKNOWN** | открытие панели, подтверждение `server-rpc`, редактирование плеча B, кнопки оценки — за пользователем |
| Реальный A/B-прогон (`opencode-dcp@2.0.6`) | **IN PROGRESS / UNKNOWN** | прогон 0.3.0 в `ab-trial` недействителен из-за утечки событий; подготовлен чистый `ab-trial-v2`, переключение A→B ещё не наблюдалось |
| Команды TUI `/ab-*` | **UNKNOWN** | зарегистрированы в коде, интерактивно в TUI не нажимались |

## 1. Автотесты

```sh
cd E:\!CODE_CLUB\2026\059_opencode-ab-lab
npm test
```

Результат: `tests 53`, `pass 53`, `fail 0` (~0,7 с).

- **`test/core.test.mjs` — 32 теста:** JSONC, конфиг и значения по умолчанию, сопоставление пакетов/плагинов, фактическое состояние плагинов, ключи проектов, **изоляция проектов** (`sameDirectory`/`sessionBelongsToProject`, порядок фильтра в `src/index.ts`, игнорирование субагента без известного родителя), `experimentId`, ротация плеч по токенам ИЛИ задачам, состояние v2, защита управляемого конфига, свёртка событий, отчёт с исключениями, разбивка по моделям, отчёт при задачах только в одном плече, готовность, качество, RPC-контракт, GUI-манифест и локали, статический guard (нет сети/`child_process`/`eval` в исходниках плагина; зависимости — только `@opencode/plugin`).
- **`test/cli-mcp.test.mjs` — 21 тест:**
  - RPC-клиент: `buildRpcUrl` (`location[directory]`), `discoverServer` (env, `service.json`, `OPENCODE_CONFIG_DIR`/`XDG_CONFIG_HOME`, порт по умолчанию, битый JSON), `rpcCall` (Basic auth, тело `{input}`, разворачивание `{output}`, ответ без обёртки, ошибки 400/401/404/500, недоступный сервер, таймаут);
  - CLI: `parseArgv` (`--flag value`, `--flag=value`, `--`, `-h`, повторяемые `--plugins`, булевы значения), `buildConfigPatch` (плагины, числа с пробелами/`_`, границы, enum, bool-алиасы), `runCli` (все команды в обычном и `--json` режиме, `--md`, приоритет `--project` над `AB_LAB_PROJECT` и cwd, `help`/`version`/`mcp-config`, ошибки);
  - форматирование: `formatStatus` (активен/пауза/остановлен/наблюдение, несовпадение и неизвестное состояние плагинов, `blockTasks: 0`, `foreign`/`disabled`/`no-tested-plugins`/`error`), `formatConfig`, `formatReport` (с предупреждениями/исключениями/моделями и без них);
  - MCP: `initialize`, `ping`, уведомления, `tools/list`, `tools/call` для всех 10 инструментов, ошибки JSON-RPC (`-32600`, `-32601`, `-32602`, `-32700` в e2e), `isError` при ошибке RPC, вызовы с `project` и без него;
  - e2e: два отдельных запуска `bin/ab-lab-mcp.mjs` по stdio против локального mock HTTP-RPC (включая `report markdown`, `pause`/`resume`/`start`/`switch_arm`/`stop`);
  - пакет и документация: `bin`-точки входа с shebang, отсутствие сторонних импортов в `bin/`, состав `files`, наличие `docs/API.md` и `docs/VERIFICATION.md` и ссылки на них.

Дополнительно:

```sh
npm run version:check        # version OK: 0.3.4 (...)
npm pack --dry-run           # 25 файлов, bin/ и docs/ входят в пакет
node --check bin/ab-lab.mjs  # и остальные 6 файлов bin/**
```

## 2. Живые проверки HTTP RPC (read-only, 0.3.0)

Сервер: `http://127.0.0.1:28894`, Basic auth `opencode:<пароль из service.json>`, проект 058 (`E:\!CODE_CLUB\2026\058_opencode-go-usage-pin`) как заведомо открытая локация.

| Запрос | Результат |
|---|---|
| `POST /api/rpc/u-ab-lab/status?location[directory]=<058>` | HTTP 200, `output.ok=true`, `version=0.3.0`, `rpcVersion=1`, `dataVersion=2`, `projectDir` = папка 058 |
| `POST /api/rpc/u-ab-lab/report?location[directory]=<058>` | HTTP 200, `markdown` 11 896 символов, `summary` с 21 ключом |
| Пример PowerShell `Invoke-RestMethod` из `docs/API.md` | PASS: вернулся `output` со статусом |
| Пример `curl` (URL с `%5Bdirectory%5D`, тело из файла) | PASS: HTTP 200, `output.ok=true` |
| Без `Authorization` | HTTP 401, `{"_tag":"UnauthorizedError","message":"Authentication required"}` |
| Неизвестный метод `/api/rpc/u-ab-lab/nope` | HTTP 400, `{"_tag":"RpcError","type":"rpc.method_not_found","message":"Unknown RPC method: u-ab-lab.nope"}` |
| `saveConfig` с `blockTokens: "abc"` | HTTP 400, `rpc.invalid_input`, `Expected number at ["blockTokens"]`; CLI-подсказка «Проверьте аргументы…» |
| `status` для несуществующей локации | HTTP 404, `{"_tag":"LocationNotFoundError", ...}`; CLI-подсказка «RPC AB Lab не найден для проекта … Убедитесь, что проект открыт в OpenCode…» |
| `opencode api post /api/rpc/u-ab-lab/status -d '{"input":{}}'` | Работает как транспорт, но всегда вызывает **локацию по умолчанию** (`C:\Users\akits`), а не текущую папку и не указанный проект; `--param location[directory]=...` в 2.6.6 игнорируется. Это ограничение `opencode api`, а не AB Lab; в `docs/API.md` исправлено |

## 3. Живые проверки CLI `ab-lab` (0.3.0; код CLI в 0.3.1 изменён только в подписях `formatStatus`)

| Команда | Результат |
|---|---|
| `ab-lab help` | PASS: справка со всеми командами и опциями |
| `ab-lab status` (cwd 059, проект открыт в OpenCode) | PASS, exit 0: `AB Lab v0.3.0 · проект E:\!CODE_CLUB\2026\059_opencode-ab-lab`, наблюдение (плечо A) |
| `ab-lab status --project F:\...\ab-trial` | PASS, exit 0: `exp-b3d36fd3`, плагины B `opencode-dcp@2.0.6`, плечо A, фактические плагины совпадают |
| `ab-lab status --project <058>` | PASS, exit 0: 28 задач A, 8 исключено (параллельные), 5 предупреждений (данные 0.3.0 загрязнены чужими сессиями — см. раздел 0) |
| `ab-lab report --json --project F:\...\ab-trial` | PASS: валидный JSON сводки (`version=0.3.0`, `readiness=insufficient`, A=0, B=0, исключений 0; `tasksTotalInExperiment=1` — та самая чужая задача) |
| `ab-lab config get --project <058>` | PASS: `blockTokens: 150000 · blockTasks: 5 · startArm: A …` |
| `ab-lab mcp-config` | PASS: JSON с `mcp.servers.ab-lab`, `command: ["node", "C:/Users/akits/AppData/Roaming/npm/node_modules/opencode-ab-lab/bin/ab-lab-mcp.mjs"]` |
| `ab-lab config set --block-tokens 999 …` | PASS (ожидаемая ошибка): `Ошибка: --block-tokens: минимум 1000, получено 999`, exit 1 |
| `ab-lab frobnicate` | PASS (ожидаемая ошибка): `Неизвестная команда: frobnicate…`, exit 1 |
| `OPENCODE_SERVER_URL=http://127.0.0.1:1 ab-lab status` | PASS (ожидаемая ошибка): `Не удалось подключиться к серверу OpenCode … Проверьте, что OpenCode запущен: opencode service status.`, exit 1 |
| `ab-lab status` для проекта, который ещё не открыт | PASS (ожидаемая ошибка): подсказка «RPC AB Lab не найден для проекта …» |

В 0.3.1 `ab-lab status` для проекта в режиме наблюдения печатает `Проектный конфиг: не требуется (проверяемые плагины не заданы)` вместо сырого `no-tested-plugins` (покрыто тестом).

## 4. Живые проверки MCP (0.3.0; код MCP в 0.3.1 не менялся)

### Через OpenCode

- В `C:\Users\akits\.config\opencode\opencode.jsonc` добавлен сервер:
  `mcp.servers.ab-lab = { "type": "local", "command": ["node", "C:/Users/akits/AppData/Roaming/npm/node_modules/opencode-ab-lab/bin/ab-lab-mcp.mjs"] }`.
- В логе OpenCode: `mcp connected server=ab-lab tools=10`.
- Вызовы `ab_lab_status` через зарегистрированный MCP-сервер вернули валидный JSON для `ab-trial` и для проекта 058.

### Напрямую `node bin/ab-lab-mcp.mjs` (stdio, живой сервер, read-only)

Сценарий: `initialize` → `notifications/initialized` → `tools/list` → `tools/call` (`status`, `config_get`, `report` для 058; `status` для `ab-trial` и 059; заведомо некорректный `config_set`).

Результат: `exit 0`, ответов 8 (уведомление без ответа), `stderr` пуст.

- `initialize`: `serverInfo {name: "ab-lab-mcp", version: "0.3.0"}`, `protocolVersion: "2024-11-05"`.
- `tools/list`: 10 инструментов (`ab_lab_status`, `ab_lab_report`, `ab_lab_config_get`, `ab_lab_config_set`, `ab_lab_pause`, `ab_lab_resume`, `ab_lab_start`, `ab_lab_stop`, `ab_lab_rate`, `ab_lab_switch_arm`).
- `ab_lab_status` / `ab_lab_config_get` / `ab_lab_report` для 058: корректные JSON (`version=0.3.0`, `projectDir=058`, `arm=A`, 28 задач A, `tasksIncluded=28`).
- `ab_lab_status` для `ab-trial`: `projectDir=ab-trial`, `testedPlugins=["opencode-dcp@2.0.6"]`, `arm=A`, `counts.A=0`, `counts.B=0`.
- `ab_lab_config_set` с `blockTokens: "abc"`: `isError: true`, текст `Ошибка AB Lab: Expected number at ["blockTokens"]` + подсказка проверить аргументы.

## 5. Профиль OpenCode и публикация (0.3.4)

- npm: `0.3.4` опубликована (2FA владельца, `npm publish --access public`); реестр `latest = 0.3.4`, tarball HTTP 200; `npm install -g opencode-ab-lab@0.3.4` установлен, `ab-lab --version` → `0.3.4`; `bin` в опубликованном пакете — `bin/ab-lab.mjs` / `bin/ab-lab-mcp.mjs`.
- Реальный профиль: `C:\Users\akits\.config\opencode\opencode.jsonc` → `opencode-ab-lab@0.3.4`; после `POST /api/location/reload` — `opencode plugin list`: `u-ab-lab 0.3.4 opencode-ab-lab@0.3.4`; `/api/plugin`: `features: {server: true, rpc: true, gui: true}`, `state: active`; лог `loading plugin id=opencode-ab-lab@0.3.4` (`…/.cache/opencode/npm/opencode-ab-lab@0.3.4/1797929697471/.../src/index.ts`).
- MCP: глобальный `C:/Users/akits/AppData/Roaming/npm/node_modules/opencode-ab-lab/bin/ab-lab-mcp.mjs` обновлён до 0.3.4; прямой stdio-прогон: `initialize` → `version 0.3.4`, `tools/list` → 10 инструментов, `ab_lab_status`/`report`/`config_get` для 058 → корректные JSON, `stderr` пуст, exit 0. В логе OpenCode MCP `ab-lab` переподключился при первом запуске нового location (`mcp connected server=ab-lab tools=10`, directory `ab-iso-check-034`).

## 6. Живая проверка изоляции проектов (0.3.4) — PASS

- После `POST /api/location/reload` (08:55:11 UTC) запущен новый проект `F:\SYSTEM_DATA_WIN11\Temp\opencode\ab-iso-check-034` (без `.opencode/ab-lab.jsonc`) и в нём выполнен headless `opencode run "Ответь ровно одним словом: ок"`.
- Первый запуск сразу после boot нового location не записался (гонка: сессия создана раньше, чем plugin setup подписался на события; в папке данных `ab-iso-check-034-3f06fa2c7e` появился только пустой каталог). Второй запуск в том же проекте записался полностью: `session.created` (`directory = F:\SYSTEM_DATA_WIN11\Temp\opencode\ab-iso-check-034`, arm A), `prompt`, `step`, `session.final`.
- Сессия `ses_d6308854affe7ylYReGomjz3I5` найдена **только** в `ab-iso-check-034-3f06fa2c7e` (`events.jsonl`, `sessions.jsonl`, `tasks.jsonl`); ни в одной другой папке данных (058, 059, akits, installers, sovet, ab-trial, uvault и др.) её нет.
- За период после reload новые события появились только в `ab-iso-check-034-3f06fa2c7e` (4 события); в 058/akits/installers/sovet/ab-trial — 0 новых событий. Это подтверждает исправление 0.3.1 на живом многопроектном профиле.
- `ab-lab status --project F:\...\ab-iso-check-034` → `AB Lab v0.3.4`, наблюдение (плечо A), задач A=1, B=0; `report --json` → `version 0.3.4`, `tasksIncluded=1`, `totalTokens=9656`, `freshTokens=8120`.
- Замечание (не блокер): при первом запуске новой папки, когда location поднимается одновременно с сессией, `session.created` может прийти до подписки плагина на события — первая сессия тогда не учитывается; последующие сессии учитываются. В локальной ветке 0.3.5 это исправлено (CASE-0027): подписка стартует до первых `await` setup, ранние события буферизуются и воспроизводятся; живая проверка после публикации/установки 0.3.5 — UNKNOWN. Для A/B-прогона в `ab-trial-v2` до публикации 0.3.5 проект по-прежнему лучше открыть заранее.

## 7. Что осталось проверить вручную

- [x] **Изоляция проектов 0.3.4 (живая):** PASS — см. раздел 6 (`ab-iso-check-034`, сессия `ses_d630...` только в своей папке данных; в остальных папках 0 новых событий).
- [ ] **GUI в OpenCode Desktop 2.6.6:** подтвердить (пользователю) вкладки «Обзор / Результат / Настройки», компактный «Обзор» и карточку «Итог», ровные отступы, отсутствие зелёных −100% при пустом B, видимую плашку наблюдения, уведомления рядом с нажатой кнопкой; подтвердить `server-rpc` для GUI-части `ab-lab`, открыть панель из индикатора `AB Lab · …`, изменить настройки плеча B и сохранить, пауза/продолжить, оценка задачи, копирование отчёта, ошибка/офлайн-состояние.
- [ ] **Полный A/B-прогон (минимум 3 задачи на плечо):** в `ab-trial-v2` пройти несколько задач в A и B, оценить `good`/`bad`/1–5, проверить `report.md`/`ab-lab report --md`. Быстрый smoke-тест механики (A=1, B=1, DCP активен только в B) уже пройден — см. раздел 10 и [LAB_TEST.md](LAB_TEST.md); для вывода об эффективности нужны ещё задачи и оценки качества.
- [ ] **TUI-команды:** `/ab-status`, `/ab-report`, `/ab-rate`, `/ab-pause`, `/ab-stop`.
- [ ] **Живые изменяющие команды CLI/MCP** на отдельном тестовом проекте (не на активном прогоне): `config set`, `pause`/`resume`, `start`/`stop`, `switch-arm`, `rate`.

## 8. Найденные замечания и что исправлено

1. **Критично (исправлено в 0.3.1/0.3.4):** утечка событий между проектами — см. раздел 0.
2. **GUI (исправлено в 0.3.2/0.3.4):** несуществующий prop `p` вместо `pad` лишал карточки и панель отступов — таблица «Результат» прилипала к краям и выглядела «съехавшей»; заменено во всех 8 местах, добавлена регрессия в GUI-тест — см. раздел 0.
3. **GUI, аудит дизайна (исправлено в 0.3.4):** невидимая плашка observe-only, уведомления/ошибки не в той карточке, устаревший футер «0.2.x», `null`-дети в header row, отсутствие `truncate` у гибких подписей, прогресс-бар без реакции на порог задач — см. раздел 0.
4. **Отчёт и GUI (исправлено в 0.3.4):** ложная дельта −100% при пустом плече B — теперь «—» до появления задач в обоих плечах — см. раздел 0.
5. **GUI, редизайн (0.3.4):** длинная панель заменена вкладками «Обзор / Результат / Настройки» с компактной сводкой и пустыми значениями «—» — см. раздел 0.
6. **Отчёт (исправлено в 0.3.1/0.3.4):** в шапке `report.md` появилась строка «вне сводки из-за несопоставимых моделей N» для задач, которые не входят в основную сводку B−A, но и не исключены фильтрами.
7. **CLI (исправлено в 0.3.1/0.3.4):** человекочитаемые подписи `no-tested-plugins` и `error` в `formatStatus`.
8. **`docs/API.md` (исправлено):** описаны реальные формы ошибок (`UnauthorizedError` 401, `LocationNotFoundError` 404, `RpcError` 400 `rpc.method_not_found`/`rpc.invalid_input`), уточнено, что `opencode api` вызывает локацию по умолчанию и не поддерживает выбор проекта.
9. **Поведение отчёта (не баг, а правило сопоставимости):** основная сводка B−A считается только по моделям, представленным в обоих плечах; пока задачи есть только в одном плече (или модели не пересекаются), `arms.A/B.tasks` в основной сводке равны 0, а реальные задачи видны в разбивке по моделям и в шапке как «вне сводки…».

## 9. Как повторить

```sh
cd E:\!CODE_CLUB\2026\059_opencode-ab-lab
npm test
npm run version:check
ab-lab --version
ab-lab status
ab-lab status --project F:\SYSTEM_DATA_WIN11\Temp\opencode\ab-trial-v2
ab-lab report --json --project F:\SYSTEM_DATA_WIN11\Temp\opencode\ab-trial-v2
ab-lab mcp-config
```

Для запуска без установленного OpenCode или без влияния на реальный профиль задайте отдельный сервер:

```powershell
$env:OPENCODE_SERVER_URL = "http://127.0.0.1:28894"
$env:OPENCODE_SERVER_PASSWORD = "<пароль из service.json>"
ab-lab status --project "C:\path\to\open-project"
```

Не запускайте изменяющие команды (`config set`, `stop`, `switch-arm`, `rate`) на проекте с идущим замером, если не хотите начать новый эксперимент или изменить его состояние.

## 10. Живой лабораторный smoke-тест A/B (0.3.5)

Выполнен 22.12.2026 в чистом временном проекте `ab-trial-v2` (fixture — [examples/ab-trial-v2](../examples/ab-trial-v2), протокол — [LAB_TEST.md](LAB_TEST.md)).

- Окружение: AB Lab 0.3.5, OpenCode 2.6.6, модель `opencode-go/deepseek-v4.1-flash`, `opencode-dcp@2.0.6`; лимит 300 с на запуск.
- Одинаковая задача №1 (`slugify.js` + тесты + `npm test`), исходные файлы проекта восстановлены перед B.
- Условия: A — `actual.activeTested=[]`; B — `actual.activeTested=["opencode-dcp"]`; у обеих задач `armCheck=ok`, `parallel=false`.
- Отчёт: `tasksTotalInExperiment=2`, `tasksIncluded=2`, все счётчики исключений — 0.
- Результат: A — 93 155 токенов, 14 563 свежих, 7 шагов, 10 инструментов, 26,2 с; B — 52 210 токенов, 24 562 свежих, 4 шага, 4 инструмента, 18,3 с. Дельта: общие токены −44,0%, свежие +68,7%, cache hit −32,6 п.п., шаги −42,9%, время −30,1%.
- Ограничение: по одной задаче на плечо, качество не оценено (A — 9 тестов, B — 6 тестов), поэтому это проверка механики, а не доказательство эффекта DCP.

## 11. Обновление 0.4.1 — две прямые кнопки плеч A/B (28.12.2026)

- Изменения: в GUI на «Обзоре» (карточка «Сейчас») и в сворачиваемой «Диагностике» на вкладке «Настройки» вместо одного переключателя A↔B — две прямые кнопки `A · стандарт` / `B · с плагинами`; текущее плечо подсвечено и недоступно для повторного нажатия, нажатие другой кнопки вызывает `switchArm({ arm })`. RPC `switchArm` принимает необязательный `arm` (`"A"`/`"B"`) и возвращает `switched` (`false` без изменений, если плечо уже выбрано); без `arm` — прежнее переключение A↔B. CLI `ab-lab switch-arm --arm A|B`, MCP `ab_lab_switch_arm` с необязательным `arm`. У «Стартового плеча» в настройках добавлено пояснение, что оно относится только к новому эксперименту.
- Проверки 28.12.2026: базовая линия до правок — `npm test` 66/66 PASS; после правок — `npm test` 66/66 PASS (расширены существующие тесты: RPC-контракт `switchArm.arm`, GUI-guard кнопок A/B, mock UI-рендер «Обзор»/«Диагностика» с нажатием кнопки A и проверкой входа `switchArm {arm:"A"}`, CLI `switch-arm --arm` включая ошибку `--arm C`, MCP `ab_lab_switch_arm.arm` и ошибку неверного `arm`, интеграционный тест прямого переключения A↔B и no-op при повторе текущего плеча); `npm run version:check` — 0.4.1; `node --check src/index.ts gui/init.js bin/lib/cli.mjs bin/lib/mcp.mjs` — OK; `npm pack --dry-run` — 35 файлов, 0.4.1.
- Живая визуальная проверка в OpenCode Desktop после установки 0.4.1 — UNKNOWN; живые изменяющие команды `switch-arm --arm` на реальном профиле не запускались (покрыты mock/интеграционными тестами).
- Релиз 28.12.2026: ветка `feat/arm-buttons-20261228`, коммит `02b13d7`, `origin/main` `3b5a1f2` → `02b13d7`, затем docs-коммиты `95c59b3`, `7871d8e`; аннотированный тег `v0.4.1` указывает на `02b13d7`, GitHub release `v0.4.1` опубликован (https://github.com/sunpole/opencode-ab-lab/releases/tag/v0.4.1); `npm publish --access public` не выполнен: `npm whoami` → E401, публикация → 404 Not found для PUT (CLI не авторизован; нужна интерактивная публикация владельцем с 2FA). npm `latest` остаётся 0.4.0; глобальный CLI/конфиг OpenCode не менялись.

## 12. Обновление 0.4.2 — кнопки A/B в шапке панели рядом с вкладками (28.12.2026)

- По отзыву владельца к скриншоту 0.4.0 («я бы прямо в обзор поставил 2 кнопки А и Б», стрелки на пустое место справа от вкладок) две компактные кнопки **A** / **B** перенесены в строку вкладок шапки панели: видны на «Обзоре», «Результате» и «Настройках»; `label` (подсказка) — «A · стандарт» / «B · с плагинами», текущее плечо подсвечено и disabled; уведомление/ошибка — `feedback("top")` сразу под строкой вкладок; дублирующая строка из карточки «Сейчас» убрана; в «Диагностике» остались полные кнопки `diag-a`/`diag-b`. В observe-only/без `testedPlugins` кнопки в шапке скрыты.
- Проверки 28.12.2026: `npm test` 66/66 PASS (обновлены GUI-guard: `feedback("top")`, `armButtons(`, `const topArms`, `...topArms`, нет `armSwitchRow(`; mock UI-рендер: кнопки `arm-a`/`arm-b` в шапке с текстами A/B, нажатие A → `switchArm {arm:"A"}`, уведомление «Плечо A включено» под шапкой, кнопки остаются на «Настройках», в «Диагностике» `diag-a`/`diag-b`); `npm run version:check` — 0.4.2; `node --check gui/init.js` — OK; `npm pack --dry-run` — 35 файлов, 0.4.2.
- Релиз 28.12.2026: коммит `477f591`, GitHub `main` fast-forward `7871d8e` → `477f591`, аннотированный тег и GitHub release `v0.4.2` опубликованы (https://github.com/sunpole/opencode-ab-lab/releases/tag/v0.4.2); затем docs-коммит `90b4a76`.
- npm 0.4.2 опубликован 28.12.2026 (время в реестре 2026-12-27T23:03:34Z, `latest` = 0.4.2, tarball 35 файлов, 861.5 kB, shasum `ebe3c2033f8d2ce9436554fce3e180cdbd938f28`): `npm login --auth-type=web` в фоне без TTY завершился на приглашении Username; владелец выполнил вход и подтверждение 2FA в отдельном окне PowerShell (`npm login --auth-type=web`, `npm whoami` → `sunpole`), затем `npm publish --access public` в отдельном окне TTY завершился exit 0 (лог npm: PUT 202, web-auth done, exit 0); реестр показал 0.4.2 через ~2 минуты обработки. Установка на ПК: `npm install -g opencode-ab-lab@0.4.2` → `ab-lab --version` 0.4.2; `opencode plugin add opencode-ab-lab@0.4.2` (bundled `opencode-cli.exe` v2.6.7) обновил глобальный `C:\Users\akits\.config\opencode\opencode.jsonc` (`opencode-ab-lab@0.4.0` → `opencode-ab-lab@0.4.2`, бэкап `F:\SYSTEM_DATA_WIN11\Temp\opencode\opencode.jsonc.bak-20261228-before-ab-lab-042`, SHA-256 сверен); `opencode plugin list` и `plugin check` показывают `u-ab-lab 0.4.2 (current)`; живой `ab-lab status --project E:\!CODE_CLUB\2026\059_opencode-ab-lab` отвечает `AB Lab v0.4.2`. Визуальная проверка новых кнопок в Desktop пользователем — за пользователем (сервер уже 0.4.2).
