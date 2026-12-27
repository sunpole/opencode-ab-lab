# AB Lab — API, CLI и MCP

AB Lab (`opencode-ab-lab`, начиная с 0.3.0) даёт три программных способа работать с плагином без кликов в интерфейсе:

| Способ | Для кого | Что умеет |
|---|---|---|
| **RPC API** (HTTP, локальный сервер OpenCode) | разработчики, скрипты, другие плагины | все операции: статус, отчёт, настройки, пауза, оценка, переключение, остановка |
| **CLI `ab-lab`** | человек в терминале, ИИ через shell | то же самое короткими командами, `--json` для машинного вывода |
| **MCP-сервер `ab-lab-mcp`** | ИИ в OpenCode и других MCP-клиентах | те же операции как MCP-инструменты `ab_lab_*` |

Все три способа работают через один и тот же RPC-слой серверной части AB Lab; статистика, запись файлов и переключение плеч всегда выполняются на сервере.

---

## 1. RPC API

Серверная часть AB Lab регистрирует RPC с id `u-ab-lab` (`RPC_VERSION = 1`) в локальном сервере OpenCode.

- **URL:** `POST http://127.0.0.1:<port>/api/rpc/u-ab-lab/<method>` (по умолчанию порт `28894`).
- **Авторизация:** HTTP Basic `opencode:<password>`; пароль лежит в `~/.config/opencode/service.json` (поле `password`), порт — в его поле `port` или по умолчанию `28894`.
- **Тело запроса:** `{"input": { ... }}`.
- **Ответ:** `{"output": { ... }}` (результат метода).
- **Ошибка:** HTTP 4xx/5xx и JSON. Наблюдаемые на OpenCode 2.6.6 формы:
  - `400` + `{"_tag":"RpcError","type":"rpc.invalid_input","message":"..."}` — вход не прошёл схему RPC;
  - `400` + `{"_tag":"RpcError","type":"rpc.method_not_found","message":"Unknown RPC method: u-ab-lab.<method>"}` — неизвестный метод;
  - `404` + `{"_tag":"LocationNotFoundError","location":{"directory":"..."},"message":"Location not found: ..."}` — проект не открыт в OpenCode (его экземпляр плагина не загружен);
  - `401` + `{"_tag":"UnauthorizedError","message":"Authentication required"}` — неверный или отсутствующий пароль.
  - Внутренние ошибки метода могут приходить как `RpcError` с типом `rpc.internal` или `rpc.unavailable`.
- **Проект (location):** RPC-экземпляр AB Lab создаётся для каждой открытой папки проекта, поэтому для вызовов по конкретному проекту передавайте query-параметр в скобочной форме:
  `?location[directory]=<url-encoded абсолютный путь к папке проекта>`.
  Проект должен быть открыт в OpenCode (Desktop или CLI), иначе его экземпляр плагина не активен и RPC вернёт ошибку.

### Методы

| Метод | input | Что делает |
|---|---|---|
| `status` | `{}` | Полный статус: версия, проект, эксперимент, профиль, плечо, блок (токены/задачи), расписание (`schedule`), живые параллельные сессии (`parallel`), диагностика журнала (`diagnostics`), фактические плагины (`actual`), `toggle`, `readiness`, `warnings`, `summary` (сводка A/B), пути к данным |
| `report` | `{}` | Пересобирает `report.md`/`report.json`; возвращает `markdown`, `aiPrompt`, `summary`, пути |
| `saveConfig` | любые из `testedPlugins` (string[]), `blockTokens` (1000…1e9), `blockTasks` (0…1000), `switchEveryMinutes` (0…10080), `startArm` (`"A"`/`"B"`), `promptPreviewChars` (0…300), `profile` (строка до 64), `pricing` (`{input, output, cacheRead, cacheWrite}` $ за 1M токенов), `manageProjectConfig`, `paused`, `enabled` | Меняет `.opencode/ab-lab.jsonc` в проекте; смена `testedPlugins`/версий начинает новый эксперимент; непустой `profile` запоминает набор плагинов в `profiles`; возвращает новый статус |
| `pause` | `{ "paused": true \| false }` | Пауза/продолжить измерения: события и ротация не идут, плечо и проектный конфиг не меняются |
| `rate` | `{ "rating": "good" \| "bad" \| "1"…"5" }` | Оценка последней завершённой задачи текущего эксперимента |
| `switchArm` | `{}` или `{ "arm": "A" \| "B" }` | Принудительно включить плечо `A` или `B` (кнопки A/B в панели) или переключить A↔B без `arm` для следующих корневых сессий; закрывает текущий блок (`switched: true`), повтор текущего плеча — без изменений (`switched: false`), текущая сессия плечо не меняет |
| `stopExperiment` | `{}` | Остановить сбор (`enabled=false`) и вернуть управляемый `.opencode/opencode.jsonc` в стандартное состояние (плечо A, без проверяемых плагинов) |

### Примеры

PowerShell (пароль из `service.json`):

```powershell
$svc = Get-Content "$env:USERPROFILE\.config\opencode\service.json" -Raw | ConvertFrom-Json
$pair = "opencode:$($svc.password)"
$auth = "Basic " + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($pair))
$proj = [uri]::EscapeDataString("F:\work\my-project")
$body = '{"input":{}}'
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:28894/api/rpc/u-ab-lab/status?location[directory]=$proj" -Headers @{ Authorization = $auth } -ContentType "application/json" -Body $body
```

curl (bash):

```bash
curl -s -u "opencode:$PASSWORD" -H "Content-Type: application/json" \
  -d '{"input":{"testedPlugins":["opencode-dcp@2.0.6"],"blockTasks":1,"startArm":"A"}}' \
  "http://127.0.0.1:28894/api/rpc/u-ab-lab/saveConfig?location%5Bdirectory%5D=$(python -c 'import urllib.parse;print(urllib.parse.quote(r"/home/me/project", safe=""))')"
```

Через CLI OpenCode (вызов уходит в **локацию по умолчанию**, обычно домашняя папка `~` — не в текущую папку и не в выбранный проект):

```powershell
opencode api post /api/rpc/u-ab-lab/status -d '{"input":{}}'
opencode api post /api/rpc/u-ab-lab/saveConfig -d '{"input":{"testedPlugins":["opencode-dcp@2.0.6"],"blockTasks":1}}'
opencode api post /api/rpc/u-ab-lab/report -d '{"input":{}}'
```

JavaScript (Node 20+):

```js
const res = await fetch("http://127.0.0.1:28894/api/rpc/u-ab-lab/status", {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: "Basic " + Buffer.from("opencode:" + password).toString("base64") },
  body: JSON.stringify({ input: {} }),
})
const { output } = await res.json()
```

> Проверено на OpenCode 2.6.6: `opencode api` не позволяет переопределить location проекта (`--param location[directory]=...` игнорируется, вызов идёт в локацию по умолчанию). Для адресных вызовов по проекту используйте CLI `ab-lab --project <dir>` / MCP-параметр `project` или HTTP с `location[directory]`.

---

## 2. CLI `ab-lab`

Ставится вместе с пакетом (bin-точка `ab-lab`). Варианты запуска:

```sh
npm install -g opencode-ab-lab@0.3.0     # тогда команда ab-lab доступна в PATH
ab-lab status

npx -y -p opencode-ab-lab@0.3.0 ab-lab status   # без глобальной установки
node "<путь к пакету>/bin/ab-lab.mjs" status     # напрямую из установленной копии
```

Сервер OpenCode CLI находит сам: `OPENCODE_SERVER_URL` (+ `OPENCODE_SERVER_PASSWORD`) или `~/.config/opencode/service.json` (порт `28894` по умолчанию). Проект — текущая папка, `--project <dir>` или env `AB_LAB_PROJECT`.

### Команды

```sh
ab-lab status [--project <dir>] [--json]
ab-lab report [--project <dir>] [--json | --md]
ab-lab config get [--project <dir>] [--json]
ab-lab config set [--project <dir>] [--plugins <spec>[,<spec>...]]... [--block-tokens <N>] [--block-tasks <N>]
                  [--start-arm A|B] [--preview-chars <N>] [--manage-config true|false]
                  [--paused true|false] [--enabled true|false] [--json]
ab-lab pause | resume | start | stop | switch-arm [--arm A|B] [--project <dir>] [--json]
ab-lab rate <good|bad|1-5> [--project <dir>] [--json]
ab-lab mcp-config
ab-lab mcp
ab-lab help | version
```

- `status` — плечо, прогресс блока (токены и задачи), фактические плагины, готовность данных, предупреждения, пути к данным.
- `report` — пересобрать и показать сводку A/B; `--json` — `summary` JSON; `--md` — полный `report.md` (таблица задач + промт для ИИ).
- `config set` — изменения уходят в `.opencode/ab-lab.jsonc`; `--plugins ""` очищает список (режим наблюдения); смена списка/версии плагина начинает новый эксперимент.
- `pause`/`resume` — измерения на паузе/продолжены (плечо и проектный конфиг не меняются); `stop` — остановить эксперимент и вернуть проектный конфиг в стандарт (плечо A); `start` — возобновить сбор.
- `rate` — оценить последнюю завершённую задачу (попадает в отчёт рядом с токенами).
- `switch-arm` — принудительно включить плечо для следующих корневых сессий: `--arm A` (стандарт) или `--arm B` (с проверяемыми плагинами); без `--arm` переключает A↔B.
- `mcp-config` — печатает готовый JSON-фрагмент `mcp.servers.ab-lab` с абсолютным путём к `ab-lab-mcp`.
- `mcp` — запускает MCP-сервер (stdio) — то же, что `ab-lab-mcp`.

### Пример быстрого теста другого плагина

```sh
cd /path/to/test-project
ab-lab config set --plugins opencode-dcp@2.0.6 --block-tokens 150000 --block-tasks 1 --start-arm A
ab-lab status
ab-lab switch-arm --arm B   # сразу включить плечо B для следующих корневых сессий (кнопка B в панели)
# ... работа в OpenCode: одна задача = новая корневая сессия ...
ab-lab switch-arm --arm A   # вернуть стандартное плечо A
ab-lab rate good
ab-lab report --json
ab-lab report --md > report.md
ab-lab stop        # вернуть проектный конфиг в стандарт (плечо A)
```

### Переменные окружения

| Переменная | Назначение |
|---|---|
| `OPENCODE_SERVER_URL` | URL сервера OpenCode (например `http://127.0.0.1:28894`); иначе берётся из `service.json` |
| `OPENCODE_SERVER_PASSWORD` | пароль Basic-аутентификации (`opencode:<password>`) при заданном `OPENCODE_SERVER_URL` |
| `OPENCODE_CONFIG_DIR` / `XDG_CONFIG_HOME` | где искать `service.json` (по умолчанию `~/.config/opencode`) |
| `AB_LAB_PROJECT` | папка проекта по умолчанию для `ab-lab` и MCP, если не передан `--project`/`project` |

---

## 3. MCP-сервер `ab-lab-mcp`

MCP-сервер работает по stdio (JSON-RPC 2.0, newline-delimited) и не требует зависимостей. Запуск: `ab-lab-mcp` (bin) или `ab-lab mcp`.

### Подключение в OpenCode

1. Установите пакет так, чтобы файл `bin/ab-lab-mcp.mjs` был доступен, например глобально: `npm install -g opencode-ab-lab@0.3.0`.
2. Получите готовый фрагмент конфигурации:

   ```sh
   ab-lab mcp-config
   ```

   Пример вывода:

   ```json
   {
     "mcp": {
       "servers": {
         "ab-lab": {
           "type": "local",
           "command": ["node", "C:/Users/me/AppData/Roaming/npm/node_modules/opencode-ab-lab/bin/ab-lab-mcp.mjs"]
         }
       }
     }
   }
   ```

3. Добавьте `ab-lab` в `mcp.servers` в `~/.config/opencode/opencode.jsonc` и перезагрузите OpenCode (`/reload` или перезапуск).
4. При необходимости задайте `"environment": { "AB_LAB_PROJECT": "F:/work/my-project" }` — проект по умолчанию для вызовов без `project`.

> В OpenCode MCP-сервер запускается из рабочей папки сервиса, а не из папки проекта. Передавайте `project` (абсолютный путь к открытому проекту) в аргументах инструмента или задайте `AB_LAB_PROJECT`.

### Инструменты

| Инструмент | Аргументы | Что делает |
|---|---|---|
| `ab_lab_status` | `project?` | Статус: плечо, блок, фактические плагины, готовность, предупреждения |
| `ab_lab_report` | `project?`, `markdown?` | Пересобрать отчёт; по умолчанию `summary` JSON, `markdown: true` — полный `report.md` |
| `ab_lab_config_get` | `project?` | Текущие настройки эксперимента |
| `ab_lab_config_set` | `project?`, `testedPlugins?`, `blockTokens?`, `blockTasks?`, `switchEveryMinutes?`, `profile?`, `pricing?`, `startArm?`, `promptPreviewChars?`, `manageProjectConfig?`, `paused?`, `enabled?` | Изменить настройки (`.opencode/ab-lab.jsonc`) |
| `ab_lab_pause` / `ab_lab_resume` | `project?` | Пауза/продолжить измерения |
| `ab_lab_start` / `ab_lab_stop` | `project?` | Запустить сбор / остановить эксперимент (проектный конфиг → стандарт, плечо A) |
| `ab_lab_rate` | `project?`, `rating` (`good`\|`bad`\|`1`…`5`) | Оценить последнюю завершённую задачу |
| `ab_lab_switch_arm` | `project?`, `arm?` (`"A"`\|`"B"`) | Включить плечо `arm` (`A` — стандарт без плагинов, `B` — с проверяемыми плагинами) для следующих корневых сессий; без `arm` — принудительно переключить A↔B |

Ответ каждого инструмента — JSON текстом в `content[0].text`; ошибки возвращаются с `isError: true` и текстом ошибки (с подсказкой).

### Примеры запросов к ИИ в OpenCode

- «AB Lab: покажи статус эксперимента в проекте `F:/work/proj`».
- «AB Lab: проверь в плече B плагин `opencode-dcp@2.0.6`, порог — 1 задача; старт с плеча A».
- «AB Lab: оцени последнюю задачу как good и покажи отчёт с разбивкой по моделям».
- «AB Lab: останови эксперимент и верни проектный конфиг в стандарт».

---

## 4. Безопасность

- RPC и CLI/MCP работают только с локальным сервером OpenCode (`127.0.0.1`); наружу ничего не отправляется.
- Пароль сервиса хранится в `~/.config/opencode/service.json` и используется только для Basic-аутентификации локального сервера; не публикуйте его и не передавайте в чаты.
- CLI/MCP не читают и не изменяют файлы проекта напрямую: все изменения идут через RPC AB Lab (`.opencode/ab-lab.jsonc`, управляемый `.opencode/opencode.jsonc` с резервной копией `.bak`, папка данных плагина).
- MCP-инструменты меняют состояние только по явному вызову; `ab_lab_stop` возвращает проектный конфиг в стандарт (плечо A).

---

## 5. Проверка и тесты

Подробный отчёт о проверках 0.3.0 (автотесты, живые RPC/CLI/MCP-проверки, пробный A/B-прогон, что осталось вручную) — в [docs/VERIFICATION.md](VERIFICATION.md).
