// opencode-ab-lab — чистая логика AB Lab: конфиг, эксперименты, плечи, свёртка событий, отчёт.
// Без сети, без файловой системы и без сторонних зависимостей (только встроенный node:crypto).
import { createHash } from "node:crypto"

export const VERSION = "0.3.3"
export const DATA_VERSION = 2
export const RPC_VERSION = 1
export const MANAGED_MARKER = "AB-LAB MANAGED FILE (opencode-ab-lab)"
export const ARMS = ["A", "B"]

export const DEFAULT_CONFIG = {
  enabled: true,
  testedPlugins: [],
  blockTokens: 150000,
  blockTasks: 5,
  startArm: "A",
  manageProjectConfig: true,
  promptPreviewChars: 0,
  paused: false,
}

// Уровни готовности данных — ориентиры для интерфейса, НЕ статистическая значимость.
export const READINESS_TIERS = [
  { level: "insufficient", minTasksPerArm: 0, label: "недостаточно данных" },
  { level: "first", minTasksPerArm: 3, label: "первые наблюдения (3–9 задач на плечо)" },
  { level: "preliminary", minTasksPerArm: 10, label: "предварительное сравнение (10–29 задач на плечо)" },
  { level: "extended", minTasksPerArm: 30, label: "расширенная выборка (30+ задач на плечо)" },
]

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
  const tasks = Number(r.blockTasks)
  const preview = Number(r.promptPreviewChars)
  return {
    enabled: r.enabled !== false,
    testedPlugins: [...new Set(tested)],
    blockTokens: Number.isFinite(block) ? Math.max(1000, Math.min(1e9, Math.floor(block))) : DEFAULT_CONFIG.blockTokens,
    blockTasks: Number.isFinite(tasks) ? Math.max(0, Math.min(1000, Math.floor(tasks))) : DEFAULT_CONFIG.blockTasks,
    startArm: r.startArm === "B" ? "B" : "A",
    manageProjectConfig: r.manageProjectConfig !== false,
    promptPreviewChars: Number.isFinite(preview) ? Math.max(0, Math.min(300, Math.floor(preview))) : DEFAULT_CONFIG.promptPreviewChars,
    paused: r.paused === true,
  }
}

/** Идентификатор эксперимента из точных спецификаций testedPlugins (порядок не важен). */
export function experimentIdFor(config) {
  const tested = config && Array.isArray(config.testedPlugins) ? config.testedPlugins.map((x) => String(x).trim()).filter(Boolean).sort() : []
  if (!tested.length) return null
  return "exp-" + createHash("sha1").update(tested.join("\n")).digest("hex").slice(0, 8)
}

/** Оценка качества задачи: good | bad | 1..5 | null. */
export function normalizeRating(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    const n = Math.round(value)
    return n >= 1 && n <= 5 ? n : null
  }
  const s = String(value ?? "").trim().toLowerCase()
  if (s === "good" || s === "хорошо" || s === "ok" || s === "+" || s === "👍") return "good"
  if (s === "bad" || s === "плохо" || s === "-" || s === "👎") return "bad"
  if (/^[1-5]$/.test(s)) return Number(s)
  return null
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

/** Фактическое состояние плагинов относительно ожидаемого для текущего плеча (для GUI-индикатора). */
export function computeActualState(pluginList, config, arm) {
  const known = pluginList !== null && pluginList !== undefined
  const tested = config && Array.isArray(config.testedPlugins) ? config.testedPlugins : []
  const activeTested = known ? activeTestedPlugins(pluginList, tested) : []
  const expectedPkgs = [...new Set(tested.map(packageName).filter(Boolean))]
  const activeSet = new Set(activeTested)
  if (arm === "B") {
    const missing = expectedPkgs.filter((p) => !activeSet.has(p))
    return { arm: "B", known, expectedTested: expectedPkgs, activeTested, matched: known && expectedPkgs.length > 0 && missing.length === 0, missing, unexpected: [] }
  }
  return { arm: "A", known, expectedTested: [], activeTested, matched: known && activeTested.length === 0, missing: [], unexpected: activeTested }
}

export function projectKey(directory) {
  const norm = String(directory ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()
  const base = (norm.split("/").filter(Boolean).pop() || "project").replace(/[^a-z0-9._-]+/gi, "_").slice(0, 32) || "project"
  const hash = createHash("sha1").update(norm).digest("hex").slice(0, 10)
  return `${base}-${hash}`
}

/** Сравнение путей двух папок проекта: слэши, хвостовой слэш и регистр Windows-путей (диск/UNC). */
export function sameDirectory(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a.trim() || !b.trim()) return false
  const norm = (v) => {
    let s = v.trim().replace(/\\/g, "/").replace(/\/+$/, "")
    if (!s) s = "/"
    return /^[A-Za-z]:/.test(s) || s.startsWith("//") ? s.toLowerCase() : s
  }
  return norm(a) === norm(b)
}

/**
 * Относится ли корневая сессия к этому экземпляру плагина.
 * OpenCode V2 рассылает события сессий всем загруженным экземплярам плагина (все открытые папки),
 * поэтому чужие session.created нужно отбрасывать по location.directory из события.
 * Если хост не прислал директорию, событие не отбрасывается (поведение до 0.3.1).
 */
export function sessionBelongsToProject(data, projectDir) {
  if (!data || typeof data !== "object") return false
  const raw =
    data.location && typeof data.location.directory === "string" && data.location.directory
      ? data.location.directory
      : typeof data.directory === "string" && data.directory
        ? data.directory
        : ""
  if (!raw) return true
  return sameDirectory(raw, projectDir)
}

// ---------------------------------------------------------------- arms & state

export function otherArm(arm) {
  return arm === "A" ? "B" : "A"
}

export function initialState(config, now = 0) {
  const experimentId = experimentIdFor(config)
  const canCompare = experimentId !== null
  return {
    version: DATA_VERSION,
    experimentId,
    experimentStartedAt: now,
    arm: canCompare && config.startArm === "B" ? "B" : "A",
    blockIndex: 0,
    tokensInBlock: 0,
    tasksInBlock: 0,
    switches: 0,
    lastSwitchAt: null,
    createdAt: now,
    updatedAt: now,
  }
}

export function normalizeState(raw, config, now = 0) {
  const base = initialState(config, now)
  if (!raw || typeof raw !== "object" || raw.version !== DATA_VERSION) return base
  const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : d)
  // Смена набора/версий проверяемых плагинов = новый эксперимент: старые счётчики не переносим.
  if ((raw.experimentId ?? null) !== (base.experimentId ?? null)) return base
  const canCompare = base.experimentId !== null
  return {
    ...base,
    arm: canCompare ? (raw.arm === "B" ? "B" : "A") : "A",
    blockIndex: num(raw.blockIndex),
    tokensInBlock: canCompare ? num(raw.tokensInBlock) : 0,
    tasksInBlock: canCompare ? num(raw.tasksInBlock) : 0,
    switches: num(raw.switches),
    lastSwitchAt: typeof raw.lastSwitchAt === "number" ? raw.lastSwitchAt : null,
    experimentStartedAt: typeof raw.experimentStartedAt === "number" ? raw.experimentStartedAt : now,
    createdAt: typeof raw.createdAt === "number" ? raw.createdAt : now,
    updatedAt: now,
  }
}

/** Токены шага прибавляются к счётчику текущего блока (только если есть тестовые плагины). */
export function addBlockTokens(state, config, tokens, now = 0) {
  if (!config.testedPlugins.length) return { ...state, tokensInBlock: 0, updatedAt: now }
  const add = Math.max(0, Math.floor(Number(tokens) || 0))
  return { ...state, tokensInBlock: (Number(state.tokensInBlock) || 0) + add, updatedAt: now }
}

/** Завершённые корневые задачи прибавляются к счётчику блока. */
export function addBlockTasks(state, config, count = 1, now = 0) {
  if (!config.testedPlugins.length) return { ...state, tasksInBlock: 0, updatedAt: now }
  const add = Math.max(0, Math.floor(Number(count) || 0))
  return { ...state, tasksInBlock: (Number(state.tasksInBlock) || 0) + add, updatedAt: now }
}

/** Пора ли переключить плечо перед созданием новой корневой сессии: порог токенов ИЛИ порог задач. */
export function needsRotation(state, config) {
  if (!config.testedPlugins.length) return false
  if ((Number(state.tokensInBlock) || 0) >= config.blockTokens) return true
  const blockTasks = Number(config.blockTasks) || 0
  return blockTasks > 0 && (Number(state.tasksInBlock) || 0) >= blockTasks
}

/**
 * Переключает плечо для НОВОЙ корневой сессии и обнуляет счётчики блока.
 * Без тестовых плагинов не переключает.
 */
export function rotateArm(state, config, now = 0) {
  const tasksInBlock = Number(state.tasksInBlock) || 0
  if (!config.testedPlugins.length) {
    return { state: { ...state, arm: "A", tokensInBlock: 0, tasksInBlock: 0, updatedAt: now }, switched: false, from: state.arm, to: "A", tokensSpent: 0, tasksSpent: 0 }
  }
  if (!needsRotation(state, config)) {
    return { state: { ...state, updatedAt: now }, switched: false, from: state.arm, to: state.arm, tokensSpent: state.tokensInBlock, tasksSpent: tasksInBlock }
  }
  const from = state.arm
  const to = otherArm(from)
  return {
    state: { ...state, arm: to, blockIndex: state.blockIndex + 1, tokensInBlock: 0, tasksInBlock: 0, switches: state.switches + 1, lastSwitchAt: now, updatedAt: now },
    switched: true,
    from,
    to,
    tokensSpent: state.tokensInBlock,
    tasksSpent: tasksInBlock,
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

export function makePromptPreview(text, maxChars = 0) {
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
      experimentId: ev && ev.experimentId !== undefined ? ev.experimentId : null,
      inferred: true,
      startedAt: num(ev && ev.t),
      endedAt: null,
      final: false,
      parallel: !!(ev && ev.parallel),
      agent: null,
      model: null,
      armMismatch: false,
      armCheck: null,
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
          experimentId: ev.experimentId !== undefined ? ev.experimentId : null,
          inferred: false,
          startedAt: t,
          endedAt: null,
          final: false,
          parallel: !!ev.parallel,
          agent: ev.agent ?? null,
          model: ev.model ?? null,
          armMismatch: !!ev.armMismatch,
          armCheck: typeof ev.armCheck === "string" ? ev.armCheck : ev.armMismatch ? "mismatch" : null,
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
        if (ev.experimentId !== undefined && s.experimentId === null) s.experimentId = ev.experimentId
        if (typeof ev.parallel === "boolean") s.parallel = ev.parallel
      }
      return runtime
    }
    case "session.parallel": {
      const s = runtime.sessions[ev.sessionID]
      if (s) s.parallel = true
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
        experimentId: s.experimentId !== null ? s.experimentId : ev.experimentId !== undefined ? ev.experimentId : null,
        promptPreview: typeof ev.preview === "string" ? ev.preview : "",
        promptChars: num(ev.chars),
        startedAt: t,
        endedAt: null,
        model: s.model ?? null,
        agent: s.agent ?? null,
        quality: null,
        ...zeroCounters(),
        latencyMs: 0,
        subTokens: 0,
        subCost: 0,
      }
      s.tasks.push(task)
      s.openTask = s.tasks.length - 1
      return runtime
    }
    case "rate": {
      const taskID = ev.taskID
      const rating = normalizeRating(ev.rating)
      if (typeof taskID !== "string" || rating === null) return runtime
      for (const sid of runtime.order) {
        const s = runtime.sessions[sid]
        if (!s) continue
        const task = s.tasks.find((x) => x.id === taskID)
        if (task) {
          task.quality = rating
          task.ratedAt = t
          break
        }
      }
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
      if (typeof ev.armCheck === "string") s.armCheck = ev.armCheck
      else if (typeof ev.armMismatch === "boolean") s.armCheck = ev.armMismatch ? "mismatch" : "ok"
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
    experimentId: s.experimentId ?? null,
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
    armCheck: s.armCheck ?? (s.armMismatch ? "mismatch" : null),
    parallel: !!s.parallel,
    activeTested: s.activeTested,
    tasks: s.tasks.length,
  }
}

function taskRow(s, task) {
  return {
    id: task.id,
    sessionID: task.sessionID,
    arm: task.arm,
    experimentId: task.experimentId !== undefined && task.experimentId !== null ? task.experimentId : s.experimentId ?? null,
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
    freshTokens: (task.input || 0) + (task.output || 0) + (task.reasoning || 0),
    cost: task.cost,
    subTokens: task.subTokens,
    latencyMs: task.latencyMs,
    stepLatencyMs: task.stepLatencyMs,
    toolCalls: task.toolCalls,
    toolOutputChars: task.toolOutputChars,
    toolErrors: task.toolErrors,
    compactions: task.compactions,
    errorSteps: task.errorSteps,
    quality: task.quality ?? null,
    ratedAt: task.ratedAt ?? null,
    armCheck: s.armCheck ?? (s.armMismatch ? "mismatch" : null),
    armMismatch: !!s.armMismatch,
    parallel: !!s.parallel,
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

/** Последняя завершённая задача (при необходимости — только из указанного эксперимента). */
export function latestFinalizedTask(runtime, experimentId) {
  const tasks = finalizedTasks(runtime)
  let best = null
  for (const t of tasks) {
    if (experimentId !== undefined && (t.experimentId ?? null) !== (experimentId ?? null)) continue
    if (!best || t.startedAt >= best.startedAt) best = t
  }
  return best
}

/** Найти задачу по id (для события rate). */
export function findTask(runtime, taskID) {
  for (const sid of runtime.order) {
    const s = runtime.sessions[sid]
    if (!s) continue
    const task = s.tasks.find((x) => x.id === taskID)
    if (task) return taskRow(s, task)
  }
  return null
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

function modelOf(task) {
  return task.model || "—"
}

export function summarizeArm(tasks, sessions, arm) {
  const ts = tasks.filter((t) => t.arm === arm)
  const sessionIDs = new Set(ts.map((t) => t.sessionID))
  const totalIn = sumBy(ts, "input")
  const totalCached = sumBy(ts, "cacheRead")
  const steps = sumBy(ts, "steps")
  const totalTokens = sumBy(ts, "totalTokens")
  const ratedTasks = ts.filter((t) => t.quality !== null && t.quality !== undefined)
  const numericRated = ratedTasks.filter((t) => typeof t.quality === "number")
  return {
    arm,
    tasks: ts.length,
    sessions: sessionIDs.size,
    totalTokens,
    freshTokens: sumBy(ts, "freshTokens"),
    medianTokensPerTask: median(ts.map((t) => t.totalTokens)),
    avgTokensPerTask: avgBy(ts, "totalTokens"),
    avgFreshPerTask: avgBy(ts, "freshTokens"),
    medianFreshPerTask: median(ts.map((t) => t.freshTokens)),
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
    avgCost: avgBy(ts, "cost"),
    rated: ratedTasks.length,
    good: ratedTasks.filter((t) => t.quality === "good").length,
    bad: ratedTasks.filter((t) => t.quality === "bad").length,
    avgQuality: numericRated.length ? numericRated.reduce((a, t) => a + t.quality, 0) / numericRated.length : 0,
    models: [...new Set(ts.map((t) => t.model).filter(Boolean))],
  }
}

export const DELTA_ROWS = [
  { key: "avgTokensPerTask", label: "Токенов на задачу (среднее)", kind: "num" },
  { key: "medianTokensPerTask", label: "Токенов на задачу (медиана)", kind: "num" },
  { key: "avgFreshPerTask", label: "Свежие токены (input+output+reasoning) на задачу", kind: "num" },
  { key: "medianFreshPerTask", label: "Свежие токены на задачу (медиана)", kind: "num" },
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

function qualityText(q) {
  if (q === "good") return "good"
  if (q === "bad") return "bad"
  if (typeof q === "number") return String(q)
  return "—"
}

export const AI_ANALYSIS_PROMPT = [
  "Ты — аналитик A/B-эксперимента над инструментом разработки OpenCode.",
  "В сообщении — отчёт «AB Lab». Плечо A — стандартная работа без проверяемых плагинов оптимизации, плечо B — стандартная работа с ними.",
  "Проанализируй цифры и ответь по пунктам:",
  "1. Хватает ли данных для вывода (уровень готовности, сколько задач в каждом плече, какие задачи исключены и почему, есть ли предупреждения)?",
  "2. Где B лучше или хуже A: токены на задачу (среднее и медиана), свежие токены (input+output+reasoning) отдельно от кэша (cache.read/cache.write), доля кэша, токенов на шаг, шаги, вывод инструментов, ошибки, компакции, время? Учитывай разбивку по моделям.",
  "3. Какие искажения могли повлиять: разная сложность и длина задач, разные модели, малое число замеров, несовпадение плеча с плагинами, параллельные сессии, субагенты?",
  "4. Что известно о качестве результата задач (оценки good/bad/1–5)? Если оценки не собраны или их мало — прямо скажи, что качество не оценено, и не делай вывод только по экономии токенов.",
  "5. Вывод: оставить плагин, убрать или продолжить сбор? Уверенность: низкая / средняя / высокая.",
  "6. Что изменить в эксперименте: сколько ещё задач набрать, какие метрики или условия добавить?",
  "Опирайся только на цифры отчёта. Если данных мало — прямо скажи «недостаточно данных» и не выдумывай результат. Экономия токенов сама по себе не доказывает пользу или вред плагина.",
].join("\n")

/** Уровень готовности данных по числу сопоставимых задач в каждом плече (ориентир, не статистика). */
export function readinessFor(tasksA, tasksB) {
  const min = Math.min(Number(tasksA) || 0, Number(tasksB) || 0)
  let tier = READINESS_TIERS[0]
  for (const t of READINESS_TIERS) if (min >= t.minTasksPerArm) tier = t
  const nextTier = READINESS_TIERS.find((t) => t.minTasksPerArm > min) || null
  return {
    level: tier.level,
    label: tier.label,
    tasksA: Number(tasksA) || 0,
    tasksB: Number(tasksB) || 0,
    minTasksPerArm: min,
    nextLevelAt: nextTier ? nextTier.minTasksPerArm : null,
    nextLabel: nextTier ? nextTier.label : null,
    note: "Ориентиры по числу задач, а не статистическая значимость. Экономия ресурсов ≠ качество результата.",
  }
}

export function buildReport({ config, state, runtime, generatedAt = Date.now(), projectDir = "", version = VERSION, toggle = null, configError = null }) {
  const experimentId = state && state.experimentId !== undefined ? state.experimentId : experimentIdFor(config)
  const allTasks = finalizedTasks(runtime)
  const sessions = allSessionRows(runtime)
  const expTasks = allTasks.filter((t) => (t.experimentId ?? null) === (experimentId ?? null))
  const otherExperimentCount = allTasks.length - expTasks.length
  const requireCheck = config.testedPlugins.length > 0
  const excluded = { mismatch: [], unknown: [], parallel: [], otherExperiment: otherExperimentCount }
  const cleanAll = []
  for (const t of expTasks) {
    if (t.parallel) {
      excluded.parallel.push(t)
      continue
    }
    if (requireCheck && t.armCheck !== "ok") {
      if (t.armCheck === "mismatch") excluded.mismatch.push(t)
      else excluded.unknown.push(t)
      continue
    }
    cleanAll.push(t)
  }
  const cleanModels = [...new Set(cleanAll.map(modelOf))]
  let comparableModels
  if (requireCheck) {
    const modelsA = new Set(cleanAll.filter((t) => t.arm === "A").map(modelOf))
    const modelsB = new Set(cleanAll.filter((t) => t.arm === "B").map(modelOf))
    comparableModels = cleanModels.filter((m) => modelsA.has(m) && modelsB.has(m))
  } else {
    comparableModels = [...new Set(cleanAll.filter((t) => t.arm === "A").map(modelOf))]
  }
  const headlineClean = cleanAll.filter((t) => comparableModels.includes(modelOf(t)))
  const sessionsFor = (taskList) => {
    const ids = new Set(taskList.map((t) => t.sessionID))
    return sessions.filter((s) => ids.has(s.sessionID))
  }
  const summarize = (taskList, arm) => summarizeArm(taskList, sessionsFor(taskList), arm)
  const A = summarize(headlineClean, "A")
  const B = summarize(headlineClean, "B")

  const models = cleanModels.map((model) => {
    const sub = cleanAll.filter((t) => modelOf(t) === model)
    const sa = summarize(sub, "A")
    const sb = summarize(sub, "B")
    const pair = sa.tasks > 0 && sb.tasks > 0
    return {
      model,
      tasksA: sa.tasks,
      tasksB: sb.tasks,
      avgTokensPerTaskA: sa.avgTokensPerTask,
      avgTokensPerTaskB: sb.avgTokensPerTask,
      avgFreshPerTaskA: sa.avgFreshPerTask,
      avgFreshPerTaskB: sb.avgFreshPerTask,
      deltaTokensPerTask: pair ? fmtDelta(sa.avgTokensPerTask, sb.avgTokensPerTask, "num") : "—",
      deltaFreshPerTask: pair ? fmtDelta(sa.avgFreshPerTask, sb.avgFreshPerTask, "num") : "—",
    }
  })
  // Разница B−A имеет смысл только когда задачи есть в обоих плечах: иначе «−100%» от пустого B вводит в заблуждение.
  const comparablePair = A.tasks > 0 && B.tasks > 0
  const deltaCell = (key, kind) => (comparablePair ? fmtDelta(A[key], B[key], kind) : "—")

  const readiness = readinessFor(A.tasks, B.tasks)
  const qualityRated = A.rated + B.rated
  const qualityNote = qualityRated > 0 ? "Оценено задач: A=" + A.rated + ", B=" + B.rated + ". Оценка субъективная (good/bad/1–5)." : "Качество выполнения задач не оценено."
  const modelsInExperiment = [...new Set(expTasks.map(modelOf))]

  const warnings = []
  if (!config.testedPlugins.length) warnings.push("Тестовые плагины не заданы (`testedPlugins` пуст): переключение плеч выключено, собирается только базовый замер (плечо A).")
  if (config.paused) warnings.push("Измерения приостановлены (`paused: true`): новые события не записываются, плечо и проектный конфиг не меняются.")
  if (config.testedPlugins.length && toggle) {
    if (toggle.status === "foreign") warnings.push(`Файл \`${toggle.file}\` уже существует и создан не AB Lab — плагин его не трогает. Переключение плеч не работает (только наблюдение). Уберите этот файл или укажите другой проект.`)
    if (toggle.status === "disabled") warnings.push("`manageProjectConfig: false` — автоматическое переключение проектного конфига выключено.")
    if (toggle.status === "error") warnings.push(`Не удалось проверить/записать проектный конфиг: ${toggle.message || "ошибка"}`)
  }
  if (configError) warnings.push(`Ошибка чтения \`.opencode/ab-lab.jsonc\`: ${configError}. Использованы настройки по умолчанию.`)
  if (readiness.level === "insufficient") {
    warnings.push(`Мало данных: сопоставимых задач A=${A.tasks}, B=${B.tasks}. Для первых наблюдений нужно хотя бы по 3 задачи на плечо, для предварительного сравнения — 10+, для расширенной выборки — 30+.`)
  }
  if (excluded.mismatch.length) {
    const sids = [...new Set(excluded.mismatch.map((t) => t.sessionID))]
    warnings.push(`Несовпадение плеча и фактически загруженных плагинов: ${excluded.mismatch.length} задач исключено из сравнения (сессии: ${sids.slice(0, 5).join(", ")}${sids.length > 5 ? "…" : ""}). Проверьте, что тестовые плагины не установлены глобально и конфиг успел перезагрузиться.`)
  }
  if (excluded.unknown.length) warnings.push(`Не удалось проверить фактические плагины (ctx.plugin.list) в ${excluded.unknown.length} задачах — они исключены из сравнения.`)
  if (excluded.parallel.length) warnings.push(`Параллельные корневые сессии: ${excluded.parallel.length} задач исключено из сравнения (плечи могли смешаться).`)
  if (otherExperimentCount > 0) warnings.push(`Задачи других экспериментов (${otherExperimentCount}) не входят в сравнение: изменился набор или версии проверяемых плагинов.`)
  if (modelsInExperiment.length > 1) warnings.push(`В замерах участвовали разные модели: ${modelsInExperiment.join(", ")}. Сводка B−A считается только по моделям, представленным в обоих плечах (${comparableModels.length ? comparableModels.join(", ") : "—"}); подробности — в разбивке по моделям.`)
  const cleanOnlyA = [...new Set(cleanAll.filter((t) => t.arm === "A").map(modelOf))].filter((m) => !cleanAll.some((t) => t.arm === "B" && modelOf(t) === m))
  const cleanOnlyB = [...new Set(cleanAll.filter((t) => t.arm === "B").map(modelOf))].filter((m) => !cleanAll.some((t) => t.arm === "A" && modelOf(t) === m))
  if (requireCheck && (cleanOnlyA.length || cleanOnlyB.length)) warnings.push("Наборы моделей в плечах различаются — учитывайте это при анализе.")
  if (cleanAll.length > 0 && qualityRated === 0) warnings.push("Качество выполнения задач не оценено: оцените результат задач командой `/ab-rate good|bad|1-5` или в панели AB Lab.")

  const excludedTotal = excluded.mismatch.length + excluded.unknown.length + excluded.parallel.length + otherExperimentCount
  const notComparable = Math.max(0, expTasks.length - (A.tasks + B.tasks) - excludedTotal)
  const lines = []
  lines.push(`# AB Lab — отчёт A/B замера (opencode-ab-lab v${version})`)
  lines.push("")
  lines.push(`- Сформирован: ${isoLocal(generatedAt)}`)
  lines.push(`- Проект: \`${projectDir || "—"}\``)
  lines.push(`- Эксперимент: ${experimentId ? `\`${experimentId}\`` : "— (наблюдение, без проверяемых плагинов)"}${config.testedPlugins.length ? " · плагины B: " + config.testedPlugins.map((p) => `\`${p}\``).join(", ") : ""}`)
  lines.push(`- Время всех замеров: ${expTasks.length} задач (в сравнении ${A.tasks + B.tasks}, исключено ${excludedTotal}${notComparable > 0 ? `, вне сводки из-за несопоставимых моделей ${notComparable}` : ""})`)
  lines.push(`- Модели в замерах: ${modelsInExperiment.length ? modelsInExperiment.join(", ") : "пока нет данных"}`)
  lines.push(`- Плечо A: стандартная работа, без проверяемых плагинов (базовый замер)`)
  lines.push(`- Плечо B: стандартная работа + проверяемые плагины${config.testedPlugins.length ? ": " + config.testedPlugins.map((p) => `\`${p}\``).join(", ") : " (не заданы)"}`)
  lines.push(`- Блок переключения: ${fmtInt(config.blockTokens)} токенов ИЛИ ${config.blockTasks > 0 ? fmtInt(config.blockTasks) + " задач" : "— (порог задач выключен)"} (токены: input + output + reasoning + cache read + cache write за корневую сессию с субагентами; переключение — на границе новой корневой сессии)`)
  lines.push(`- Состояние: следующее плечо **${state.arm}**, блок №${state.blockIndex + 1}, накоплено ${fmtInt(state.tokensInBlock)} / ${fmtInt(config.blockTokens)} токенов и ${fmtInt(state.tasksInBlock || 0)} / ${config.blockTasks > 0 ? fmtInt(config.blockTasks) : "∞"} задач, переключений: ${state.switches}`)
  lines.push(`- Готовность данных: **${readiness.label}** (сопоставимых задач A=${A.tasks}, B=${B.tasks}; ориентир по числу задач, не статистическая значимость)`)
  if (config.paused) lines.push("- Измерения: **пауза** (`paused: true`)")
  if (config.enabled === false) lines.push("- Сбор: **остановлен** (`enabled: false`)")
  if (toggle && toggle.status) lines.push(`- Переключатель проектного конфига: ${toggle.status}${toggle.file ? ` (\`${toggle.file}\`)` : ""}`)
  lines.push("")
  lines.push("## 1. Предупреждения и ограничения")
  lines.push("")
  if (warnings.length) for (const w of warnings) lines.push(`- ${w}`)
  else lines.push("- Нет.")
  if (cleanAll.length > 0) lines.push(`- Качество результата: ${qualityNote}`)
  lines.push("")
  lines.push("## 2. Сводка по плечам (сопоставимые модели; на одну задачу = один запрос пользователя)")
  lines.push("")
  lines.push(`Готовность данных: **${readiness.label}**. Сравниваются только чистые задачи текущего эксперимента: без несовпадения плеча, без параллельных сессий, модели, представленные в обоих плечах.`)
  lines.push("")
  lines.push("| Метрика | A: стандартная работа | B: с оптимизацией | Разница B−A |")
  lines.push("|---|---:|---:|---:|")
  lines.push(`| Задач / сессий | ${A.tasks} / ${A.sessions} | ${B.tasks} / ${B.sessions} | — |`)
  lines.push(`| Суммарно токенов | ${fmtInt(A.totalTokens)} | ${fmtInt(B.totalTokens)} | ${deltaCell("totalTokens", "num")} |`)
  for (const row of DELTA_ROWS) {
    lines.push(`| ${row.label} | ${fmtMetric(A[row.key], row.kind)} | ${fmtMetric(B[row.key], row.kind)} | ${deltaCell(row.key, row.kind)} |`)
  }
  lines.push(`| Aux-токены (заголовок/компакция), сумма | ${fmtInt(A.auxTokens)} | ${fmtInt(B.auxTokens)} | ${deltaCell("auxTokens", "num")} |`)
  lines.push(`| Оценено задач (good / bad) | ${A.rated} (${A.good} / ${A.bad}) | ${B.rated} (${B.good} / ${B.bad}) | — |`)
  lines.push(`| Средняя оценка (1–5) | ${A.avgQuality ? fmtDec(A.avgQuality, 2) : "—"} | ${B.avgQuality ? fmtDec(B.avgQuality, 2) : "—"} | ${A.avgQuality && B.avgQuality ? fmtDelta(A.avgQuality, B.avgQuality, "num") : "—"} |`)
  lines.push("")
  lines.push("## 3. По моделям")
  lines.push("")
  if (!models.length) {
    lines.push("Сопоставимых задач пока нет.")
  } else {
    lines.push("| Модель | Задач A | Задач B | Токенов/задачу A | Токенов/задачу B | B−A (токены) | Свежие/задачу A | Свежие/задачу B | B−A (свежие) |")
    lines.push("|---|---:|---:|---:|---:|---:|---:|---:|---:|")
    for (const m of models) {
      lines.push(`| ${sanitizeCell(m.model, 40)} | ${m.tasksA} | ${m.tasksB} | ${fmtInt(m.avgTokensPerTaskA)} | ${fmtInt(m.avgTokensPerTaskB)} | ${m.deltaTokensPerTask} | ${fmtInt(m.avgFreshPerTaskA)} | ${fmtInt(m.avgFreshPerTaskB)} | ${m.deltaFreshPerTask} |`)
    }
    lines.push("")
    lines.push("Сводка B−A в разделе 2 считается только по моделям, которые есть в обоих плечах. Задачи на других моделях видны здесь и не смешиваются с основной сводкой.")
  }
  lines.push("")
  lines.push("## 4. Задачи по порядку (текущий эксперимент)")
  lines.push("")
  if (!expTasks.length) {
    lines.push("Завершённых задач пока нет.")
  } else {
    lines.push("| # | Время | Плечо | Модель | Шаги | Токены | Свежие | Кэш, % | Инстр. вывод, симв. | Ошибки | Время, с | Качество | Запрос (кратко) |")
    lines.push("|---:|---|:---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---|")
    expTasks.forEach((t, i) => {
      const cachePct = t.input + t.cacheRead > 0 ? (t.cacheRead / (t.input + t.cacheRead)) * 100 : 0
      const errors = (t.toolErrors || 0) + (t.errorSteps || 0)
      let flag = t.arm === "B" ? "B" : "A"
      if (t.parallel) flag += " ∥парал."
      if (t.armCheck === "mismatch") flag += " ⚠плечо"
      if (t.armCheck !== "ok" && t.armCheck !== "mismatch" && requireCheck) flag += " ?плечо"
      lines.push(
        `| ${i + 1} | ${isoLocal(t.startedAt)} | ${flag} | ${sanitizeCell(t.model || "—", 32)} | ${t.steps}${t.subSteps ? ` + ${t.subSteps}суб.` : ""} | ${fmtInt(t.totalTokens)} | ${fmtInt(t.freshTokens)} | ${fmtDec(cachePct, 1)} | ${fmtInt(t.toolOutputChars)} | ${errors} | ${fmtDec((t.latencyMs || 0) / 1000, 1)} | ${qualityText(t.quality)} | ${sanitizeCell(t.promptPreview || "—", 60)} |`,
      )
    })
  }
  lines.push("")
  lines.push("## 5. Запрос для ИИ-анализа")
  lines.push("")
  lines.push("Скопируй этот отчёт целиком (или файл `report.md`) и отправь ИИ вместе с текстом ниже:")
  lines.push("")
  lines.push("```text")
  lines.push(AI_ANALYSIS_PROMPT)
  lines.push("```")
  lines.push("")

  const markdown = lines.join("\n")
  const delta = {}
  for (const row of DELTA_ROWS) delta[row.key] = comparablePair ? fmtDelta(A[row.key], B[row.key], row.kind) : "—"
  const summary = {
    tool: "opencode-ab-lab",
    version,
    dataVersion: DATA_VERSION,
    rpcVersion: RPC_VERSION,
    generatedAt,
    projectDir,
    experimentId,
    config: { ...config },
    state: { arm: state.arm, blockIndex: state.blockIndex, tokensInBlock: state.tokensInBlock, tasksInBlock: state.tasksInBlock || 0, switches: state.switches },
    toggle,
    arms: { A, B },
    delta,
    readiness,
    models,
    quality: {
      note: qualityNote,
      A: { rated: A.rated, good: A.good, bad: A.bad, avgScore: A.avgQuality },
      B: { rated: B.rated, good: B.good, bad: B.bad, avgScore: B.avgQuality },
    },
    warnings,
    verdict: readiness.level === "insufficient" ? "недостаточно данных для вывода" : "данных достаточно для предварительного вывода; окончательный вывод — после ИИ-анализа",
    tasksIncluded: A.tasks + B.tasks,
    tasksExcluded: {
      mismatch: excluded.mismatch.length,
      unknown: excluded.unknown.length,
      parallel: excluded.parallel.length,
      otherExperiment: otherExperimentCount,
    },
    tasksTotalInExperiment: expTasks.length,
    sessionsIncluded: sessions.length,
  }
  return { markdown, summary }
}
