// Human-readable output for the ab-lab CLI (no dependencies).

function fmtInt(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, " ")
}

function fmtDec(n, digits = 1) {
  const v = Number(n)
  if (!Number.isFinite(v)) return "—"
  return v.toFixed(digits)
}

function fmtSec(ms) {
  const v = Number(ms) || 0
  return v >= 1000 ? fmtDec(v / 1000, 1) : String(Math.round(v))
}

function statusLabel(s) {
  if (!s.enabled) return "остановлен"
  if (s.paused) return "пауза"
  if (s.experiment && s.experiment.observeOnly) return "наблюдение (плечо A, плагины B не заданы)"
  return "активен"
}

export function formatStatus(s) {
  if (!s || typeof s !== "object") return String(s)
  const cfg = s.config || {}
  const actual = s.actual || {}
  const b = s.block || {}
  const exp = s.experiment || {}
  const sm = s.summary || {}
  const ex = sm.tasksExcluded || {}
  const tested = (cfg.testedPlugins || []).length ? cfg.testedPlugins.join(", ") : "не заданы (только наблюдение)"
  const lines = []
  lines.push(`AB Lab v${s.version || "?"} · проект ${s.projectDir || "—"}`)
  lines.push(`Эксперимент: ${exp.id || "— (наблюдение)"} · плагины B: ${tested}`)
  lines.push(`Следующее плечо: ${s.arm === "A" ? "A — стандартная работа, без проверяемых плагинов" : "B — стандартная работа + проверяемые плагины"}`)
  lines.push(
    `Блок №${(b.index || 0) + 1}: ${fmtInt(b.tokens)} / ${fmtInt(b.blockTokens)} токенов · ${b.tasks || 0} / ${b.blockTasks > 0 ? b.blockTasks : "∞"} задач · переключений: ${s.switches || 0}`,
  )
  lines.push(`Сбор: ${statusLabel(s)} · фактические плагины: ${actual.known === false ? "не удалось проверить" : actual.matched ? "совпадают с плечом" : "НЕ совпадают с плечом"}`)
  if (actual.known !== false && actual.matched === false) {
    if (actual.missing && actual.missing.length) lines.push(`  Не загружены: ${actual.missing.join(", ")}`)
    if (actual.unexpected && actual.unexpected.length) lines.push(`  Загружены неожиданно: ${actual.unexpected.join(", ")}`)
  }
  const readiness = s.readiness || sm.readiness || {}
  const arms = sm.arms || {}
  const excluded = ex.mismatch || ex.unknown || ex.parallel || ex.otherExperiment
  lines.push(
    `Готовность: ${readiness.label || "—"} · задач A=${arms.A ? arms.A.tasks : 0}, B=${arms.B ? arms.B.tasks : 0} · исключено: ${excluded || 0} (плечо ${ex.mismatch || 0}, не проверено ${ex.unknown || 0}, параллельно ${ex.parallel || 0}, др. эксп. ${ex.otherExperiment || 0})`,
  )
  if (s.toggle && s.toggle.status && !["unchanged", "written"].includes(s.toggle.status)) {
    const t = s.toggle
    const note =
      t.status === "foreign"
        ? "чужой .opencode/opencode.jsonc — не трогаю, переключение не работает"
        : t.status === "disabled"
          ? "manageProjectConfig=false"
          : t.status === "no-tested-plugins"
            ? "не требуется (проверяемые плагины не заданы)"
            : t.status === "error"
              ? `ошибка: ${t.message || "не удалось записать"}`
              : t.message || t.status
    lines.push(`Проектный конфиг: ${note}`)
  }
  const warnings = Array.isArray(s.warnings) ? s.warnings : Array.isArray(sm.warnings) ? sm.warnings : []
  if (warnings.length) {
    lines.push(`Предупреждений: ${warnings.length}`)
    for (const w of warnings) lines.push(`  • ${w}`)
  }
  lines.push(`Данные: ${s.dataDir || "—"}`)
  lines.push(`Отчёт: ${s.reportPath || "—"}`)
  return lines.join("\n")
}

export function formatConfig(s) {
  if (!s || typeof s !== "object") return String(s)
  const c = s.config || {}
  const exp = s.experiment || {}
  const b = s.block || {}
  const lines = []
  lines.push(`Проект: ${s.projectDir || "—"}`)
  lines.push(`Эксперимент: ${exp.id || "— (наблюдение)"}`)
  lines.push(`Проверяемые плагины (B): ${(c.testedPlugins || []).length ? c.testedPlugins.join(", ") : "не заданы"}`)
  lines.push(`blockTokens: ${c.blockTokens} · blockTasks: ${c.blockTasks > 0 ? c.blockTasks : "0 (выключен)"} · startArm: ${c.startArm}`)
  lines.push(`manageProjectConfig: ${c.manageProjectConfig} · promptPreviewChars: ${c.promptPreviewChars} · paused: ${c.paused} · enabled: ${c.enabled}`)
  lines.push(`Сейчас: плечо ${s.arm || "—"}, блок №${(b.index || 0) + 1}, ${fmtInt(b.tokens)} / ${fmtInt(b.blockTokens)} токенов, ${b.tasks || 0} / ${b.blockTasks > 0 ? b.blockTasks : "∞"} задач`)
  return lines.join("\n")
}

export function formatReport(summary) {
  if (!summary || typeof summary !== "object") return String(summary)
  const A = (summary.arms && summary.arms.A) || {}
  const B = (summary.arms && summary.arms.B) || {}
  const d = summary.delta || {}
  const readiness = summary.readiness || {}
  const quality = summary.quality || {}
  const ex = summary.tasksExcluded || {}
  const lines = []
  lines.push(`AB Lab v${summary.version || "?"} · отчёт A/B · проект ${summary.projectDir || "—"}`)
  lines.push(`Эксперимент: ${summary.experimentId || "— (наблюдение)"} · сформирован ${summary.generatedAt ? new Date(summary.generatedAt).toLocaleString() : "—"}`)
  lines.push(`Готовность данных: ${readiness.label || "—"} (сопоставимых задач A=${A.tasks || 0}, B=${B.tasks || 0})`)
  if (readiness.note) lines.push(readiness.note)
  lines.push("")
  lines.push("Метрика                              A            B            B−A")
  const row = (label, a, b, delta) => lines.push(label.padEnd(36) + String(a).padStart(12) + String(b).padStart(13) + String(delta || "—").padStart(13))
  row("Задач (в сравнении)", A.tasks || 0, B.tasks || 0, "—")
  row("Токенов / задачу", fmtInt(A.avgTokensPerTask), fmtInt(B.avgTokensPerTask), d.avgTokensPerTask)
  row("Свежих токенов / задачу", fmtInt(A.avgFreshPerTask), fmtInt(B.avgFreshPerTask), d.avgFreshPerTask)
  row("Кэш-чтение / задачу", fmtInt(A.avgCacheRead), fmtInt(B.avgCacheRead), d.avgCacheRead)
  row("Время / задачу, с", fmtSec(A.avgLatencyMs), fmtSec(B.avgLatencyMs), d.avgLatencyMs)
  row("Ошибок шагов / задачу", fmtDec(A.avgErrorSteps, 2), fmtDec(B.avgErrorSteps, 2), "—")
  row("Оценено good / bad", `${A.good || 0} / ${A.bad || 0}`, `${B.good || 0} / ${B.bad || 0}`, "—")
  row("Средняя оценка (1–5)", A.avgQuality ? fmtDec(A.avgQuality, 2) : "—", B.avgQuality ? fmtDec(B.avgQuality, 2) : "—", "—")
  if (quality.note) lines.push(`Качество: ${quality.note}`)
  if (Array.isArray(summary.models) && summary.models.length > 1) {
    lines.push("")
    lines.push("По моделям (сводка B−A — только по моделям, представленным в обоих плечах):")
    for (const m of summary.models) {
      lines.push(`  ${m.model}: A ${m.tasksA} / B ${m.tasksB} задач · токенов/задачу A ${fmtInt(m.avgTokensPerTaskA)} → B ${fmtInt(m.avgTokensPerTaskB)} (${m.deltaTokensPerTask || "—"})`)
    }
  }
  const excluded = (ex.mismatch || 0) + (ex.unknown || 0) + (ex.parallel || 0) + (ex.otherExperiment || 0)
  if (excluded) lines.push(`Исключено из сравнения: ${excluded} (плечо ${ex.mismatch || 0}, не проверено ${ex.unknown || 0}, параллельно ${ex.parallel || 0}, другие эксперименты ${ex.otherExperiment || 0})`)
  const warnings = Array.isArray(summary.warnings) ? summary.warnings : []
  lines.push("")
  if (warnings.length) {
    lines.push(`Предупреждения (${warnings.length}):`)
    for (const w of warnings) lines.push(`  • ${w}`)
  } else {
    lines.push("Предупреждений нет.")
  }
  lines.push("")
  lines.push("Полный отчёт с таблицей задач и промтом для ИИ: ab-lab report --md (или report.md в папке данных).")
  return lines.join("\n")
}
