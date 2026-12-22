# AB Lab — лабораторный проект `ab-trial-v2`

Мини-проект для живого smoke-теста AB Lab с реальным плагином оптимизации. Он не запускается в `npm test` и не используется в CI: нужен OpenCode, модель и `opencode-dcp@2.0.6`.

## Быстрый запуск

1. Скопируйте папку `examples/ab-trial-v2` во временное место.
2. Откройте её в OpenCode (Desktop или CLI) и дождитесь загрузки `u-ab-lab` 0.3.5+.
3. Убедитесь, что `ab-lab status --project <папка>` показывает эксперимент с `opencode-dcp@2.0.6`, плечо A, `blockTasks=1`.
4. В новом корневом чате выполните задачу 1 из `TASKS.md`.
5. После завершения задачи переключите плечо:
   ```powershell
   ab-lab switch-arm --project <папка>
   ```
6. Подождите перезагрузку OpenCode и проверьте, что `actual.activeTested` содержит `opencode-dcp`.
7. Восстановите исходные файлы проекта (кроме `.opencode`) и выполните ту же задачу в новом корневом чате.
8. Соберите отчёт: `ab-lab report --md --project <папка>` или `ab-lab report --json --project <папка>`.

Полный протокол и запись первого прогона — в [`docs/LAB_TEST.md`](../../docs/LAB_TEST.md).
