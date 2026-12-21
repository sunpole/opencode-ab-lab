# История изменений AB Lab

> Разработка велась с помощью ИИ: **DeepSeek V4.1 Flash 1214 (Max)** (`deepseek-v4.1-flash`, reasoning effort `max`). Подробнее — в [CREDITS.md](CREDITS.md).

## 0.1.1 — 2026-12-22

- **Единый источник версии — `package.json`.** Добавлен `scripts/sync-version.mjs`: `npm run version:sync` проверяет раздел `CHANGELOG.md` и синхронизирует `src/core.mjs` (`VERSION`), локальный `VERSION.txt` (если есть) и ссылки на версию в `README.md`; `npm run version:check` (входит в `npm test` и `prepublishOnly`) блокирует публикацию при расхождении версий.
- **Публикация в npm.** Пакет `opencode-ab-lab@0.1.1` опубликован в npm; README обновлён: установка из npm (`opencode plugin add opencode-ab-lab@0.1.1`) или с GitHub, убрана пометка «npm-пакет пока не опубликован».
- Документация: порядок выпуска версии описан в `CONTRIBUTING.md` и `PUBLISHING.md`.

## 0.1.0 — 2026-12-22

Первый публичный выпуск: серверный плагин OpenCode V2 для автоматического A/B-замера плагинов оптимизации (MIT).

### Что вошло

- **Плагин `opencode-ab-lab` (id `u-ab-lab`)**: автоматическое сравнение работы без плагинов оптимизации (плечо A) и с ними (плечо B).
- **Переключение плеча по блоку токенов** (`blockTokens`, по умолчанию 150 000) перед новой корневой сессией. Токены шагов и субагентов копятся в счётчике; текущая сессия плечо не меняет.
- **Управляемый проектный `.opencode/opencode.jsonc`** с меткой `AB-LAB MANAGED FILE (opencode-ab-lab)`: плечо A — пустой список плагинов, плечо B — список `testedPlugins`. Чужие файлы не перезаписываются (режим наблюдения и предупреждение в отчёте). Без `testedPlugins` плагин ничего не переключает и в проект не пишет.
- **Настройки проекта** в `.opencode/ab-lab.jsonc`: `enabled`, `testedPlugins`, `blockTokens`, `startArm`, `manageProjectConfig`, `promptPreviewChars`; пример — `examples/ab-lab.example.jsonc`.
- **Сбор метрик** по задачам и сессиям: токены (`input`, `output`, `reasoning`, `cache.read`, `cache.write`), стоимость, шаги, субагенты, вызовы инструментов и размер их вывода, ошибки шагов и инструментов, компакции, aux-расходы (заголовок/компакция), задержки. Сверка плеча с фактически загруженными плагинами через `ctx.plugin.list()`.
- **Локальные данные без сети**: `events.jsonl`, `tasks.jsonl`, `sessions.jsonl`, `state.json`, `report.md`, `report.json` в `%LOCALAPPDATA%\opencode\opencode-ab-lab\projects\<ключ>\` (Windows) или `$XDG_STATE_HOME/opencode/opencode-ab-lab` / `~/.local/state/opencode/opencode-ab-lab`; переопределение — `OPENCODE_AB_LAB_DIR`.
- **Отчёт `report.md`**: сводка по плечам, разница B−A, таблица задач, предупреждения (мало данных, несовпадение плеча и плагинов, разные модели, конфликт конфига) и готовый запрос для ИИ-анализа; машинный `report.json`.
- **Команды**: `/ab-status` и `/ab-report`.
- **Приватность**: тексты ответов и содержимое инструментов не сохраняются; от запроса пользователя хранится только `promptPreviewChars` символов (по умолчанию 60, `0` — отключить).
- **Публикация**: публичный GitHub-репозиторий `sunpole/opencode-ab-lab` (MIT), файлы `LICENSE`, `CREDITS.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, шаблоны GitHub, `scripts/install.ps1` и `scripts/install.sh` (установка и удаление всего пакета без CLI и npm), `PUBLISHING.md`.
- **Тесты**: `npm test` — 20/20 PASS (JSONC, конфиг, плечи, управляемый конфиг, свёртка событий, replay, отчёт, защита от сети). Живой headless-прогон `opencode run`: приём событий, задача в `tasks.jsonl`, отчёт `report.md`. Реальное переключение A↔B с плагином оптимизации и команды в интерактивном TUI — UNKNOWN (см. README).
- **npm-пакет пока не опубликован.**

### Ранние версии

- Версий до 0.1.0 нет; `v0.1.0` — первый тег репозитория.
