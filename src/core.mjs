// opencode-ab-lab — чистая логика AB Lab: конфиг, состояние плеч, свёртка событий, отчёт.
// Без сети, без файловой системы и без сторонних зависимостей (только встроенный node:crypto).
import { createHash } from "node:crypto"

export const VERSION = "0.1.1"
export const MANAGED_MARKER = "AB-LAB MANAGED FILE (opencode-ab-lab)"
export const ARMS = ["A", "B"]

export const DEFAULT_CONFIG = {
  enabled: true,
  testedPlugins: [],
  blockTokens: 150000,
  startArm: "A",
  manageProjectConfig: true,
  promptPreviewChars: 60,
}

// ---------------------------------------------------------------- JSONC

/** Убирает комментарии //, /* *\/ и висячие запятые вне строк; результат — строгий JSON. */
export function stripJsonc(src) {
  const s = String(src ?? "").replace(/^\uFEFF/, "")
  let out = ""
  let i = 0
  let inStr = false
  while (i < s.length) {
    const c = s[i]
    const n = s[i + 1]
    if (inStr) {
      out += c
      if (c === "\\") {
        out += n ?? ""
        i += 2
        continue
      }
      if (c === '"') inStr = false
      i++
      continue
    }
    if (c === '"') {
      inStr = true
      out += c
      i++
      continue
    }
    if (c === "/" && n === "/") {
      while (i < s.length && s[i] !== "\n") i++
      continue
    }
    if (c === "/" && n === "*") {
      i += 2
      while (i < s.length && !(s[i] === "*" && s[i + 1] === "/")) i++
      i += 2
      continue
    }
    if (c === ",") {
      let j = i + 1
      while (j < s.length) {
        if (/\s/.test(s[j])) {
          j++
          continue
        }
        if (s[j] === "/" && s[j + 1] === "/") {
          while (j < s.length && s[j] !== "\n") j++
          continue
        }
        if (s[j] === "/" && s[j + 1] === "*") {
          j += 2
          while (j < s.length && !(s[j] === "*" && s[j + 1] === "/")) j++
          j += 2
          continue
        }
        break
      }
      if (s[j] === "}" || s[j] === "]") {
        i++
        continue
      }
    }
    out += c
    i++
  }
  return out
}

export function parseJsonc(src) {
  return JSON.parse(stripJsonc(src))
}

// ---------------------------------------------------------------- config

export function normalizeConfig(raw) {
  const r = raw && typeof raw === "object" ? raw : {}
  const tested = Array.isArray(r.testedPlugins)
    ? r.testedPlugins.filter((x) => typeof x === "string" && x.trim() !== "").map((x) => x.trim())
    : []
  const block = Number(r.blockTokens)
  const preview = Number(r.promptPreviewChars)
  return {
    enabled: r.enabled !== false,
    testedPlugins: [...new Set(tested)],
    blockTokens: Number.isFinite(block) ? Math.max(1000, Math.min(1e9, Math.floor(block))) : DEFAULT_CONFIG.blockTokens,
    startArm: r.startArm === "B" ? "B" : "A",
    manageProjectConfig: r.manageProjectConfig !== false,
    promptPreviewChars: Number.isFinite(preview) ? Math.max(0, Math.min(300, Math.floor(preview))) : DEFAULT_CONFIG.promptPreviewChars,
  }
}

/** Имя пакета из спецификации вида `pkg@1.2.3`, `@scope/pkg@latest`, `github:user/repo#ref`. */
export function packageName(spec) {
  const s = String(spec ?? "").trim()
  if (!s) return ""
  if (s.startsWith("github:") || s.startsWith("git+") || s.startsWith("http") || s.startsWith("file:") || s.startsWith(".") || s.startsWith("/") || /^[A-Za-z]:[\\/]/.test(s)) {
    return s.replace(/[#?].*$/, "")
  }
  if (s.startsWith("@")) {
    const at = s.indexOf("@", 1)
    const slash = s.indexOf("/")
    if (at > slash && slash > 0) return s.slice(0, at)
    return s
  }
  const at = s.indexOf("@")
  return at > 0 ? s.slice(0, at) : s
}

/** Какие из тестовых плагинов реально активны по ответу ctx.plugin.list() (best-effort). */
export function activeTestedPlugins(pluginList, testedPlugins) {
  const list = Array.isArray(pluginList) ? pluginList : pluginList && Array.isArray(pluginList.data) ? pluginList.data : []
  const active = []
  for (const spec of testedPlugins) {
    const pkg = packageName(spec)
    if (!pkg) continue
    const hit = list.find((p) => {
      if (!p || typeof p !== "object") return false
      if (p.state && p.state.status && p.state.status !== "active") return false
      const src = p.source || {}
      const id = typeof p.id === "string" ? p.id : ""
      const target = typeof src.target === "string" ? src.target : ""
      const pth = typeof src.path === "string" ? src.path.replace(/\\/g, "/") : ""
      return (
        id === pkg ||
        target === pkg ||
        id.startsWith(pkg + "@") ||
        target.startsWith(pkg + "@") ||
        pth.endsWith("/" + pkg) ||
        pth === pkg
      )
    })
    if (hit) active.push(pkg)
  }
  return active
}

export function projectKey(directory) {
  const norm = String(directory ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()
  const base = (norm.split("/").filter(Boolean).pop() || "project").replace(/[^a-z0-9._-]+/gi, "_").slice(0, 32) || "project"
  const hash = createHash("sha1").update(norm).digest("hex").slice(0, 10)
  return `${base}-${hash}`
}

// ---------------------------------------------------------------- arms & state

export function otherArm(arm) {
  return arm === "A" ? "B" : "A"
}

export function initialState(config, now = 0) {
  const canCompare = config.testedPlugins.length > 0
  return {
    version: 1,
    arm: canCompare && config.startArm === "B" ? "B" : "A",
    blockIndex: 0,
    tokensInBlock: 0,
    switches: 0,
    lastSwitchAt: null,
    createdAt: now,
    updatedAt: now,
  }
}

export function normalizeState(raw, config, now = 0) {
  const base = initialState(config, now)
  if (!raw || typeof raw !== "object" || raw.version !== 1) return base
  const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : d)
  const canCompare = config.testedPlugins.length > 0
  return {
    ...base,
    arm: canCompare ? (raw.arm === "B" ? "B" : "A") : "A",
    blockIndex: num(raw.blockIndex),
    tokensInBlock: canCompare ? num(raw.tokensInBlock) : 0,
    switches: num(raw.switches),
    lastSwitchAt: typeof raw.lastSwitchAt === "number" ? raw.lastSwitchAt : null,
    createdAt: typeof raw.createdAt === "number" ? raw.createdAt : now,
    updatedAt: now,
  }
}

/** Токены шага прибавляются к счётчику текущего блока (только если есть тестовые плагины). */
export function addBlockTokens(state, config, tokens, now = 0) {
  if (!config.testedPlugins.length) return { ...state, tokensInBlock: 0, updatedAt: now }
  const add = Math.max(0, Math.floor(Number(tokens) || 0))
  return { ...state, tokensInBlock: state.tokensInBlock + add, updatedAt: now }
}

/** Пора ли переключить плечо перед созданием новой корневой сессии. */
export function needsRotation(state, config) {
  return config.testedPlugins.length > 0 && state.tokensInBlock >= config.blockTokens
}

/**
 * Переключает плечо для НОВОЙ корневой сессии и обнуляет счётчик блока.
 * Без тестовых плагинов не переключает.
 */
export function rotateArm(state, config, now = 0) {
  if (!config.testedPlugins.length) {
    return { state: { ...state, arm: "A", tokensInBlock: 0, updatedAt: now }, switched: false, from: state.arm, to: "A", tokensSpent: 0 }
  }
  if (state.tokensInBlock < config.blockTokens) {
    return { state: { ...state, updatedAt: now }, switched: false, from: state.arm, to: state.arm, tokensSpent: state.tokensInBlock }
  }
  const from = state.arm
  const to = otherArm(from)
  return {
    state: { ...state, arm: to, blockIndex: state.blockIndex + 1, tokensInBlock: 0, switches: state.switches + 1, lastSwitchAt: now, updatedAt: now },
    switched: true,
    from,
    to,
    tokensSpent: state.tokensInBlock,
  }
}

// ---------------------------------------------------------------- managed project config

export function classifyProjectConfig(existingText) {
  if (existingText === null || existingText === undefined) return "absent"
  return String(existingText).includes(MANAGED_MARKER) ? "managed" : "foreign"
}

export function expectedManagedConfig(arm, config) {
  const plugins = arm === "B" ? config.testedPlugins : []
  return [
    `// ${MANAGED_MARKER}. Не редактируй вручную: файл перезаписывается плагином opencode-ab-lab.`,
    `// Плечо: ${arm} — ${arm === "B" ? "с тестовыми плагинами оптимизации" : "без тестовых плагинов (базовый замер)"}`,
    "{",
    '  "$schema": "https://opencode.ai/config.json",',
    `  "plugins": ${JSON.stringify(plugins)}`,
    "}",
    "",
  ].join("\n")
}

// ---------------------------------------------------------------- tokens & preview

export function tokenFields(tokens) {
  const t = tokens && typeof tokens === "object" ? tokens : {}
  const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0)
  const cache = t.cache && typeof t.cache === "object" ? t.cache : {}
  return { input: num(t.input), output: num(t.output), reasoning: num(t.reasoning), cacheRead: num(cache.read), cacheWrite: num(cache.write) }
}

export function sumTokens(o) {
  if (!o) return 0
  return (o.input || 0) + (o.output || 0) + (o.reasoning || 0) + (o.cacheRead || 0) + (o.cacheWrite || 0)
}

export function modelLabel(m) {
  if (!m) return null
  if (typeof m === "string") return m
  const p = m.providerID ?? m.provider
  const id = m.id ?? m.modelID
  if (!p || !id) return null
  return `${p}/${id}${m.variant ? "#" + m.variant : ""}`
}

export function makePromptPreview(text, maxChars = 60) {
  const n = Math.max(0, Math.floor(Number(maxChars) || 0))
  if (!n) return ""
  const clean = String(text ?? "").replace(/\s+/g, " ").trim()
  if (clean.length <= n) return clean
  return clean.slice(0, n).trimEnd() + "…"
}

export function contentChars(content) {
  if (typeof content === "string") return content.length
  if (!Array.isArray(content)) return 0
  let total = 0
  for (const block of content) {
    if (typeof block === "string") {
      total += block.length
    } else if (block && typeof block === "object") {
      if (block.type === "text" && typeof block.text === "string") total += block.text.length
      else {
        try {
          total += JSON.stringify(block).length
        } catch {
          /* ignore */
        }
      }
    }
  }
  return total
}

// ---------------------------------------------------------------- runtime reducer

function zeroCounters() {
  return {
    steps: 0,
    subSteps: 0,
    input: 0,
    output: 0,
    reasoning: 0,
    cacheRead: 0,
    cacheWrite: 0,
    cost: 0,
    stepLatencyMs: 0,
    errorSteps: 0,
    toolCalls: 0,
    toolOutputChars: 0,
    toolErrors: 0,
    compactions: 0,
    auxTokens: 0,
    auxCost: 0,
    subTokens: 0,
    subCost: 0,
  }
}

export function createRuntime() {
  return { sessions: {}, order: [] }
}

function num(v) {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : 0
}

function ensureRoot(runtime, id, ev) {
  let s = runtime.sessions[id]
  if (!s) {
    s = {
      sessionID: id,
      rootID: id,
      parentID: null,
      directory: ev && ev.directory ? ev.directory : null,
      title: null,
      arm: ev && ev.arm === "B" ? "B" : "A",
      inferred: true,
      startedAt: num(ev && ev.t),
      endedAt: null,
      final: false,
      agent: null,
      model: null,
      armMismatch: false,
      activeTested: null,
      tasks: [],
      openTask: -1,
      ...zeroCounters(),
    }
    runtime.sessions[id] = s
    runtime.order.push(id)
  }
  return s
}

function closeOpenTask(s, t) {
  if (s.openTask < 0) return
  const task = s.tasks[s.openTask]
  if (task && task.endedAt === null) {
    task.endedAt = t
    task.latencyMs = Math.max(0, t - task.startedAt)
  }
  s.openTask = -1
}

function currentTask(s) {
  return s.openTask >= 0 ? s.tasks[s.openTask] : null
}

/** Применяет одно событие журнала к runtime (мутирует и возвращает runtime). */
export function applyEvent(runtime, ev) {
  if (!ev || typeof ev !== "object" || typeof ev.type !== "string") return runtime
  const t = num(ev.t)
  switch (ev.type) {
    case "session.created": {
      const id = ev.sessionID
      if (typeof id !== "string" || !id) return runtime
      let s = runtime.sessions[id]
      if (!s) {
        s = {
          sessionID: id,
          rootID: id,
          parentID: typeof ev.parentID === "string" ? ev.parentID : null,
          directory: ev.directory ?? null,
          title: ev.title ?? null,
          arm: ev.arm === "B" ? "B" : "A",
          inferred: false,
          startedAt: t,
          endedAt: null,
          final: false,
          agent: ev.agent ?? null,
          model: ev.model ?? null,
          armMismatch: !!ev.armMismatch,
          activeTested: Array.isArray(ev.activeTested) ? ev.activeTested : null,
          tasks: [],
          openTask: -1,
          ...zeroCounters(),
        }
        runtime.sessions[id] = s
        runtime.order.push(id)
      } else {
        if (ev.title) s.title = ev.title
        if (ev.agent) s.agent = ev.agent
        if (ev.model) s.model = ev.model
        if (typeof ev.armMismatch === "boolean") s.armMismatch = ev.armMismatch
        if (Array.isArray(ev.activeTested)) s.activeTested = ev.activeTested
        if (ev.arm === "A" || ev.arm === "B") s.arm = ev.arm
      }
      return runtime
    }
    case "prompt": {
      const id = ev.sessionID
      if (typeof id !== "string" || !id) return runtime
      const s = ensureRoot(runtime, id, ev)
      closeOpenTask(s, t)
      s.final = false
      s.endedAt = null
      const task = {
        id: `${id}:t${s.tasks.length + 1}`,
        sessionID: id,
        rootID: id,
        arm: s.arm,
        promptPreview: typeof ev.preview === "string" ? ev.preview : "",
        promptChars: num(ev.chars),
        startedAt: t,
        endedAt: null,
        model: s.model ?? null,
        agent: s.agent ?? null,
        ...zeroCounters(),
        latencyMs: 0,
        subTokens: 0,
        subCost: 0,
      }
      s.tasks.push(task)
      s.openTask = s.tasks.length - 1
      return runtime
    }
    case "step": {
      const id = ev.sessionID
      if (typeof id !== "string" || !id) return runtime
      const s = ensureRoot(runtime, id, ev)
      const sub = !!ev.sub
      const tk = { input: num(ev.input), output: num(ev.output), reasoning: num(ev.reasoning), cacheRead: num(ev.cacheRead), cacheWrite: num(ev.cacheWrite) }
      const total = sumTokens(tk)
      const cost = num(ev.cost)
      const latency = num(ev.latencyMs)
      const task = currentTask(s)
      const targets = [s]
      if (task) targets.push(task)
      for (const o of targets) {
        if (sub) o.subSteps += 1
        else o.steps += 1
        o.input += tk.input
        o.output += tk.output
        o.reasoning += tk.reasoning
        o.cacheRead += tk.cacheRead
        o.cacheWrite += tk.cacheWrite
        o.cost += cost
        o.stepLatencyMs += latency
        if (ev.error) o.errorSteps += 1
        if (sub) {
          o.subTokens = (o.subTokens || 0) + total
          o.subCost = (o.subCost || 0) + cost
        }
      }
      if (task) {
        if (ev.model && !task.model) task.model = ev.model
        if (ev.agent && !task.agent) task.agent = ev.agent
      }
      if (ev.model) s.model = ev.model
      if (ev.agent) s.agent = ev.agent
      return runtime
    }
    case "tool": {
      const id = ev.sessionID
      if (typeof id !== "string" || !id) return runtime
      const s = ensureRoot(runtime, id, ev)
      const task = currentTask(s)
      const chars = num(ev.chars)
      for (const o of task ? [s, task] : [s]) {
        o.toolCalls += 1
        o.toolOutputChars += chars
        if (ev.ok === false) o.toolErrors += 1
      }
      return runtime
    }
    case "compaction": {
      const s = runtime.sessions[ev.sessionID]
      if (!s) return runtime
      s.compactions += 1
      const task = currentTask(s)
      if (task) task.compactions += 1
      return runtime
    }
    case "aux": {
      const s = runtime.sessions[ev.sessionID]
      if (!s) return runtime
      s.auxTokens += num(ev.tokens)
      s.auxCost += num(ev.cost)
      return runtime
    }
    case "session.observe": {
      const s = runtime.sessions[ev.sessionID]
      if (!s) return runtime
      if (typeof ev.armMismatch === "boolean") s.armMismatch = ev.armMismatch
      if (Array.isArray(ev.activeTested)) s.activeTested = ev.activeTested
      return runtime
    }
    case "session.final": {
      // idle корневой сессии: закрывает текущую задачу; сессия может продолжиться новым запросом.
      const s = runtime.sessions[ev.sessionID]
      if (!s) return runtime
      closeOpenTask(s, t)
      s.endedAt = t
      s.final = true
      return runtime
    }
    default:
      return runtime
  }
}

export function rebuildRuntime(events) {
  const runtime = createRuntime()
  for (const ev of events || []) applyEvent(runtime, ev)
  return runtime
}

export function sessionTotalTokens(s) {
  return sumTokens(s)
}

function sessionRow(s) {
  const total = sumTokens(s)
  return {
    sessionID: s.sessionID,
    arm: s.arm,
    title: s.title,
    directory: s.directory,
    agent: s.agent,
    model: s.model,
    startedAt: s.startedAt,
    endedAt: s.endedAt,
    totalTokens: total,
    input: s.input,
    output: s.output,
    reasoning: s.reasoning,
    cacheRead: s.cacheRead,
    cacheWrite: s.cacheWrite,
    cost: s.cost,
    auxTokens: s.auxTokens,
    auxCost: s.auxCost,
    steps: s.steps,
    subSteps: s.subSteps,
    subTokens: s.subTokens,
    errorSteps: s.errorSteps,
    toolCalls: s.toolCalls,
    toolOutputChars: s.toolOutputChars,
    toolErrors: s.toolErrors,
    compactions: s.compactions,
    armMismatch: s.armMismatch,
    activeTested: s.activeTested,
    tasks: s.tasks.length,
  }
}

function taskRow(s, task) {
  return {
    id: task.id,
    sessionID: task.sessionID,
    arm: task.arm,
    model: task.model,
    agent: task.agent,
    startedAt: task.startedAt,
    endedAt: task.endedAt,
    promptPreview: task.promptPreview,
    promptChars: task.promptChars,
    steps: task.steps,
    subSteps: task.subSteps,
    input: task.input,
    output: task.output,
    reasoning: task.reasoning,
    cacheRead: task.cacheRead,
    cacheWrite: task.cacheWrite,
    totalTokens: sumTokens(task),
    cost: task.cost,
    subTokens: task.subTokens,
    latencyMs: task.latencyMs,
    stepLatencyMs: task.stepLatencyMs,
    toolCalls: task.toolCalls,
    toolOutputChars: task.toolOutputChars,
    toolErrors: task.toolErrors,
    compactions: task.compactions,
    errorSteps: task.errorSteps,
    sessionTitle: s.title,
    directory: s.directory,
  }
}

/** Завершённые задачи (есть endedAt) в хронологическом порядке. */
export function finalizedTasks(runtime) {
  const rows = []
  for (const id of runtime.order) {
    const s = runtime.sessions[id]
    if (!s) continue
    for (const task of s.tasks) {
      if (task.endedAt !== null) rows.push(taskRow(s, task))
    }
  }
  rows.sort((a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : 1))
  return rows
}

/** Завершённые (бывшие idle) корневые сессии. */
export function finalizedSessions(runtime) {
  const rows = []
  for (const id of runtime.order) {
    const s = runtime.sessions[id]
    if (s && s.final) rows.push(sessionRow(s))
  }
  rows.sort((a, b) => a.startedAt - b.startedAt)
  return rows
}

/** Все известные корневые сессии (включая активные) — для sessions.jsonl и предупреждений. */
export function allSessionRows(runtime) {
  const rows = []
  for (const id of runtime.order) {
    const s = runtime.sessions[id]
    if (s) rows.push(sessionRow(s))
  }
  rows.sort((a, b) => a.startedAt - b.startedAt)
  return rows
}

// ---------------------------------------------------------------- report

function median(values) {
  const a = values.filter((v) => Number.isFinite(v)).sort((x, y) => x - y)
  if (!a.length) return 0
  const mid = Math.floor(a.length / 2)
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2
}

function sumBy(rows, key) {
  return rows.reduce((acc, r) => acc + (Number(r[key]) || 0), 0)
}

function avgBy(rows, key) {
  return rows.length ? sumBy(rows, key) / rows.length : 0
}

export function summarizeArm(tasks, sessions, arm) {
  const ts = tasks.filter((t) => t.arm === arm)
  const sessionIDs = new Set(ts.map((t) => t.sessionID))
  const totalIn = sumBy(ts, "input")
  const totalCached = sumBy(ts, "cacheRead")
  const steps = sumBy(ts, "steps")
  const totalTokens = sumBy(ts, "totalTokens")
  return {
    arm,
    tasks: ts.length,
    sessions: sessionIDs.size,
    totalTokens,
    medianTokensPerTask: median(ts.map((t) => t.totalTokens)),
    avgTokensPerTask: avgBy(ts, "totalTokens"),
    avgInput: avgBy(ts, "input"),
    avgCacheRead: avgBy(ts, "cacheRead"),
    avgCacheWrite: avgBy(ts, "cacheWrite"),
    avgOutput: avgBy(ts, "output"),
    avgReasoning: avgBy(ts, "reasoning"),
    cacheHitPct: totalIn + totalCached > 0 ? (totalCached / (totalIn + totalCached)) * 100 : 0,
    tokensPerStep: steps > 0 ? totalTokens / steps : 0,
    avgSteps: avgBy(ts, "steps"),
    avgSubSteps: avgBy(ts, "subSteps"),
    avgSubTokens: avgBy(ts, "subTokens"),
    avgToolCalls: avgBy(ts, "toolCalls"),
    avgToolOutputChars: avgBy(ts, "toolOutputChars"),
    avgToolErrors: avgBy(ts, "toolErrors"),
    avgCompactions: avgBy(ts, "compactions"),
    avgErrorSteps: avgBy(ts, "errorSteps"),
    avgLatencyMs: avgBy(ts, "latencyMs"),
    medianLatencyMs: median(ts.map((t) => t.latencyMs)),
    avgStepLatencyMs: avgBy(ts, "stepLatencyMs"),
    auxTokens: (sessions || []).filter((s) => s.arm === arm).reduce((a, s) => a + (s.auxTokens || 0), 0),
    totalCost: sumBy(ts, "cost"),
    models: [...new Set(ts.map((t) => t.model).filter(Boolean))],
  }
}

export const DELTA_ROWS = [
  { key: "avgTokensPerTask", label: "Токенов на задачу (среднее)", kind: "num" },
  { key: "medianTokensPerTask", label: "Токенов на задачу (медиана)", kind: "num" },
  { key: "avgInput", label: "Входные токены (без кэша), среднее", kind: "num" },
  { key: "avgCacheRead", label: "Токены из кэша, среднее", kind: "num" },
  { key: "avgCacheWrite", label: "Запись в кэш, среднее", kind: "num" },
  { key: "avgOutput", label: "Выходные токены, среднее", kind: "num" },
  { key: "avgReasoning", label: "Токены рассуждений, среднее", kind: "num" },
  { key: "cacheHitPct", label: "Доля попаданий в кэш, %", kind: "pp" },
  { key: "tokensPerStep", label: "Токенов на шаг", kind: "num" },
  { key: "avgSteps", label: "Шагов на задачу", kind: "num" },
  { key: "avgSubSteps", label: "Шагов субагентов на задачу", kind: "num" },
  { key: "avgSubTokens", label: "Токенов субагентов на задачу", kind: "num" },
  { key: "avgToolCalls", label: "Вызовов инструментов на задачу", kind: "num" },
  { key: "avgToolOutputChars", label: "Символов вывода инструментов на задачу", kind: "num" },
  { key: "avgToolErrors", label: "Ошибок инструментов на задачу", kind: "num" },
  { key: "avgErrorSteps", label: "Ошибок шагов на задачу", kind: "num" },
  { key: "avgCompactions", label: "Компакций на задачу", kind: "num" },
  { key: "avgLatencyMs", label: "Время задачи, мс (среднее)", kind: "num" },
  { key: "medianLatencyMs", label: "Время задачи, мс (медиана)", kind: "num" },
]

function fmtInt(n) {
  const v = Math.round(Number(n) || 0)
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00A0")
}

function fmtDec(n, digits = 1) {
  const v = Number(n)
  if (!Number.isFinite(v)) return "—"
  return v.toFixed(digits).replace(".", ",")
}

function fmtMetric(value, kind) {
  if (kind === "pp") return fmtDec(value, 1) + "%"
  return fmtInt(value)
}

function fmtDelta(a, b, kind) {
  if (kind === "pp") {
    const d = (Number(b) || 0) - (Number(a) || 0)
    const sign = d > 0 ? "+" : d < 0 ? "-" : ""
    return `${sign}${fmtDec(Math.abs(d), 1)} п.п.`
  }
  const av = Number(a) || 0
  const bv = Number(b) || 0
  if (av === 0) return bv === 0 ? "0%" : "—"
  const pct = ((bv - av) / av) * 100
  const sign = pct > 0 ? "+" : pct < 0 ? "-" : ""
  return `${sign}${fmtDec(Math.abs(pct), 1)}%`
}

function sanitizeCell(s, max = 70) {
  const clean = String(s ?? "").replace(/\s+/g, " ").replace(/\|/g, "\\|").trim()
  return clean.length > max ? clean.slice(0, max - 1) + "…" : clean
}

function isoLocal(ms) {
  try {
    const d = new Date(ms)
    const pad = (x) => String(x).padStart(2, "0")
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  } catch {
    return "—"
  }
}

export const AI_ANALYSIS_PROMPT = [
  "Ты — аналитик A/B-эксперимента над инструментом разработки OpenCode.",
  "В сообщении — отчёт «AB Lab». Плечо A — работа без плагинов оптимизации, плечо B — с ними.",
  "Проанализируй цифры и ответь по пунктам:",
  "1. Хватает ли данных для вывода (сколько задач в каждом плече, есть ли предупреждения)?",
  "2. Где B лучше или хуже A: токены на задачу (среднее и медиана), входные/выходные токены, доля кэша, токенов на шаг, шаги, вывод инструментов, ошибки, компакции, время?",
  "3. Какие искажения могли повлиять: разная сложность и длина задач, разные модели, малое число замеров, несовпадение плеча с плагинами, субагенты?",
  "4. Вывод: оставить плагин, убрать или продолжить сбор? Уверенность: низкая / средняя / высокая.",
  "5. Что изменить в эксперименте: сколько ещё задач набрать, какие метрики или условия добавить?",
  "Опирайся только на цифры отчёта. Если данных мало — прямо скажи «недостаточно данных» и не выдумывай результат.",
].join("\n")

export function buildReport({ config, state, runtime, generatedAt = Date.now(), projectDir = "", version = VERSION, toggle = null, configError = null }) {
  const tasks = finalizedTasks(runtime)
  const sessions = allSessionRows(runtime)
  const A = summarizeArm(tasks, sessions, "A")
  const B = summarizeArm(tasks, sessions, "B")
  const warnings = []

  if (!config.testedPlugins.length) warnings.push("Тестовые плагины не заданы (`testedPlugins` пуст): переключение плеч выключено, собирается только базовый замер (плечо A).")
  if (config.testedPlugins.length && toggle) {
    if (toggle.status === "foreign") warnings.push(`Файл \`${toggle.file}\` уже существует и создан не AB Lab — плагин его не трогает. Переключение плеч не работает (только наблюдение). Уберите этот файл или укажите другой проект.`)
    if (toggle.status === "disabled") warnings.push("`manageProjectConfig: false` — автоматическое переключение проектного конфига выключено.")
    if (toggle.status === "error") warnings.push(`Не удалось проверить/записать проектный конфиг: ${toggle.message || "ошибка"}`)
  }
  if (configError) warnings.push(`Ошибка чтения \`.opencode/ab-lab.jsonc\`: ${configError}. Использованы настройки по умолчанию.`)
  if (A.tasks < 3 || B.tasks < 3) warnings.push(`Мало данных: задач A=${A.tasks}, B=${B.tasks}. Для предварительного вывода нужно хотя бы по 3 задачи на плечо, надёжнее — по 10+.`)
  const badSessions = sessions.filter((s) => s.armMismatch)
  if (badSessions.length) warnings.push(`Несовпадение плеча и фактически загруженных плагинов в ${badSessions.length} сессиях: ${badSessions.slice(0, 5).map((s) => `${s.sessionID} (плечо ${s.arm})`).join(", ")}. Проверьте, что тестовые плагины не установлены глобально и конфиг успел перезагрузиться.`)
  const allModels = [...new Set(tasks.map((t) => t.model).filter(Boolean))]
  if (allModels.length > 1) warnings.push(`В замерах участвовали разные модели: ${allModels.join(", ")}. Сравнение плеч может быть искажено.`)
  if (config.testedPlugins.length && A.tasks >= 3 && B.tasks >= 3) {
    const onlyA = A.models.filter((m) => !B.models.includes(m))
    const onlyB = B.models.filter((m) => !A.models.includes(m))
    if (onlyA.length || onlyB.length) warnings.push("Наборы моделей в плечах различаются — учитывайте это при анализе.")
  }

  const lines = []
  lines.push(`# AB Lab — отчёт A/B замера (opencode-ab-lab v${version})`)
  lines.push("")
  lines.push(`- Сформирован: ${isoLocal(generatedAt)}`)
  lines.push(`- Проект: \`${projectDir || "—"}\``)
  lines.push(`- Модели в замерах: ${allModels.length ? allModels.join(", ") : "пока нет данных"}`)
  lines.push(`- Плечо A: без тестовых плагинов (базовый замер)`)
  lines.push(`- Плечо B: с тестовыми плагинами${config.testedPlugins.length ? ": " + config.testedPlugins.map((p) => `\`${p}\``).join(", ") : " (не заданы)"}`)
  lines.push(`- Блок переключения: ${fmtInt(config.blockTokens)} токенов (сумма input + output + reasoning + cache read + cache write за корневую сессию с субагентами); переключение — на границе сессии`)
  lines.push(`- Состояние: следующее плечо **${state.arm}**, блок №${state.blockIndex + 1}, накоплено ${fmtInt(state.tokensInBlock)} / ${fmtInt(config.blockTokens)} токенов, переключений: ${state.switches}`)
  if (toggle && toggle.status) lines.push(`- Переключатель проектного конфига: ${toggle.status}${toggle.file ? ` (\`${toggle.file}\`)` : ""}`)
  lines.push("")
  lines.push("## 1. Предупреждения")
  lines.push("")
  if (warnings.length) for (const w of warnings) lines.push(`- ${w}`)
  else lines.push("- Нет.")
  lines.push("")
  lines.push("## 2. Сводка по плечам (на одну задачу = один запрос пользователя)")
  lines.push("")
  lines.push("| Метрика | A: без оптимизации | B: с оптимизацией | Разница B−A |")
  lines.push("|---|---:|---:|---:|")
  lines.push(`| Задач / сессий | ${A.tasks} / ${A.sessions} | ${B.tasks} / ${B.sessions} | — |`)
  lines.push(`| Суммарно токенов | ${fmtInt(A.totalTokens)} | ${fmtInt(B.totalTokens)} | ${fmtDelta(A.totalTokens, B.totalTokens, "num")} |`)
  for (const row of DELTA_ROWS) {
    lines.push(`| ${row.label} | ${fmtMetric(A[row.key], row.kind)} | ${fmtMetric(B[row.key], row.kind)} | ${fmtDelta(A[row.key], B[row.key], row.kind)} |`)
  }
  lines.push(`| Aux-токены (заголовок/компакция), сумма | ${fmtInt(A.auxTokens)} | ${fmtInt(B.auxTokens)} | ${fmtDelta(A.auxTokens, B.auxTokens, "num")} |`)
  lines.push("")
  lines.push("## 3. Задачи по порядку")
  lines.push("")
  if (!tasks.length) {
    lines.push("Завершённых задач пока нет.")
  } else {
    lines.push("| # | Время | Плечо | Модель | Шаги | Токены | Кэш, % | Инстр. вывод, симв. | Ошибки | Время, с | Запрос (кратко) |")
    lines.push("|---:|---|:---:|---|---:|---:|---:|---:|---:|---:|---|")
    tasks.forEach((t, i) => {
      const cachePct = t.input + t.cacheRead > 0 ? (t.cacheRead / (t.input + t.cacheRead)) * 100 : 0
      const errors = (t.toolErrors || 0) + (t.errorSteps || 0)
      const flag = t.arm === "B" ? "B" : "A"
      lines.push(
        `| ${i + 1} | ${isoLocal(t.startedAt)} | ${flag}${t.arm === "B" ? "" : ""} | ${sanitizeCell(t.model || "—", 32)} | ${t.steps}${t.subSteps ? ` + ${t.subSteps}суб.` : ""} | ${fmtInt(t.totalTokens)} | ${fmtDec(cachePct, 1)} | ${fmtInt(t.toolOutputChars)} | ${errors} | ${fmtDec((t.latencyMs || 0) / 1000, 1)} | ${sanitizeCell(t.promptPreview || "—", 60)} |`,
      )
    })
  }
  lines.push("")
  lines.push("## 4. Запрос для ИИ-анализа")
  lines.push("")
  lines.push("Скопируй этот отчёт целиком (или файл `report.md`) и отправь ИИ вместе с текстом ниже:")
  lines.push("")
  lines.push("```text")
  lines.push(AI_ANALYSIS_PROMPT)
  lines.push("```")
  lines.push("")

  const markdown = lines.join("\n")
  const delta = {}
  for (const row of DELTA_ROWS) delta[row.key] = fmtDelta(A[row.key], B[row.key], row.kind)
  const summary = {
    tool: "opencode-ab-lab",
    version,
    generatedAt,
    projectDir,
    config: { ...config },
    state: { arm: state.arm, blockIndex: state.blockIndex, tokensInBlock: state.tokensInBlock, switches: state.switches },
    toggle,
    arms: { A, B },
    delta,
    warnings,
    verdict: A.tasks >= 3 && B.tasks >= 3 ? "данных достаточно для предварительного вывода; окончательный вывод — после ИИ-анализа" : "недостаточно данных для вывода",
    tasksIncluded: tasks.length,
    sessionsIncluded: sessions.length,
  }
  return { markdown, summary }
}
