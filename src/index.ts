// opencode-ab-lab — серверный плагин OpenCode V2 (id: u-ab-lab) + RPC для GUI OpenCode Desktop.
// Наблюдает за сессиями, переключает плечи A/B по блоку токенов ИЛИ задач (через управляемый
// проектный .opencode/opencode.jsonc), пишет локальные логи + report.md и отдаёт статус/управление по RPC.
// Сеть не используется. Зависимости: только встроенные модули Node и @opencode/plugin.
import { Plugin } from "@opencode/plugin"
import { Rpc } from "@opencode/plugin/rpc"
import * as fs from "node:fs/promises"
import * as path from "node:path"
import * as os from "node:os"
import {
  VERSION,
  DATA_VERSION,
  RPC_VERSION,
  DEFAULT_CONFIG,
  normalizeConfig,
  parseJsonc,
  projectKey,
  initialState,
  normalizeState,
  addBlockTokens,
  addBlockTasks,
  needsRotation,
  rotateArm,
  otherArm,
  expectedManagedConfig,
  classifyProjectConfig,
  activeTestedPlugins,
  computeActualState,
  packageName,
  tokenFields,
  sumTokens,
  contentChars,
  contentBytes,
  byteLengthOf,
  promptHashFor,
  modelLabel,
  makePromptPreview,
  normalizeRating,
  nextTimeSwitchAt,
  createRuntime,
  applyEvent,
  rebuildRuntime,
  finalizedTasks,
  allSessionRows,
  latestFinalizedTask,
  buildReport,
  experimentIdFor,
  sessionBelongsToProject,
  AI_ANALYSIS_PROMPT,
} from "./core.mjs"
import { RPC_DEFINITION } from "./rpc-contract.mjs"
import { readText, writeAtomic, writeFileWithBackup, readJsonFileWithBackup, readEventLogs, rotateEventLog, EVENT_LOG_MAX_BYTES } from "./fs-store.mjs"

const PREFIX = "[ab-lab]"
const AbLabRpc = Rpc.define(RPC_DEFINITION)

function stateRoot(options) {
  if (options && typeof options.stateDir === "string" && options.stateDir) return options.stateDir
  if (process.env.OPENCODE_AB_LAB_DIR) return process.env.OPENCODE_AB_LAB_DIR
  if (process.platform === "win32" && process.env.LOCALAPPDATA) return path.join(process.env.LOCALAPPDATA, "opencode", "opencode-ab-lab")
  const base = process.env.XDG_STATE_HOME || path.join(os.homedir(), ".local", "state")
  return path.join(base, "opencode", "opencode-ab-lab")
}

function fmtInt(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00A0")
}

function num(v) {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : 0
}

function errMsg(e) {
  return String((e && e.message) || e)
}

export default Plugin.define({
  id: "u-ab-lab",
  async setup(ctx) {
    // Подписка на события должна начаться до первых await setup: иначе первая сессия,
    // созданная сразу после открытия/перезагрузки location, теряется (CASE-0027).
    const controller = new AbortController()
    const earlyEvents = []
    let eventSink = (event) => { earlyEvents.push(event) }
    let eventLoopStarted = false
    function startEventPump() {
      if (eventLoopStarted) return
      eventLoopStarted = true
      void (async () => {
        try {
          for await (const event of ctx.event.subscribe({ signal: controller.signal })) {
            eventSink(event)
          }
        } catch (e) {
          if (!controller.signal.aborted) console.error(PREFIX, "subscription error:", errMsg(e))
        }
      })()
    }
    startEventPump()

    // Хук execute.before даёт аргументы вызова инструмента (в событиях их нет):
    // по ним считаем байты входа/записи, не читая и не сохраняя содержимое.
    const toolInputBytes = new Map()
    let toolHookRegistration = null
    if (ctx.tool && typeof ctx.tool.hook === "function") {
      try {
        toolHookRegistration = await ctx.tool.hook("execute.before", (event) => {
          if (!event || typeof event.sessionID !== "string" || typeof event.id !== "string") return
          const key = `${event.sessionID}:${event.id}`
          toolInputBytes.set(key, byteLengthOf(event.input))
          if (toolInputBytes.size > 500) toolInputBytes.delete(toolInputBytes.keys().next().value)
        })
      } catch (e) {
        console.error(PREFIX, "tool hook failed:", errMsg(e))
      }
    }

    const projectDir = ctx.location && ctx.location.directory ? ctx.location.directory : process.cwd()
    const cfgFile = path.join(projectDir, ".opencode", "ab-lab.jsonc")

    let config = normalizeConfig(DEFAULT_CONFIG)
    let configError = null
    try {
      const raw = await readText(cfgFile)
      if (raw != null) config = normalizeConfig(parseJsonc(raw))
    } catch (e) {
      configError = errMsg(e)
      console.error(PREFIX, "config error:", configError)
    }

    const dir = path.join(stateRoot(ctx.options), "projects", projectKey(projectDir))
    const files = {
      dir,
      state: path.join(dir, "state.json"),
      events: path.join(dir, "events.jsonl"),
      tasks: path.join(dir, "tasks.jsonl"),
      sessions: path.join(dir, "sessions.jsonl"),
      report: path.join(dir, "report.md"),
      summary: path.join(dir, "report.json"),
    }
    await fs.mkdir(dir, { recursive: true })

    const now0 = Date.now()
    let state = initialState(config, now0)
    try {
      const loaded = await readJsonFileWithBackup(files.state)
      if (loaded.value != null) {
        state = normalizeState(loaded.value, config, now0)
        if (loaded.source === "bak") console.error(PREFIX, "state restored from backup (.bak):", files.state + ".bak")
      } else if (loaded.error) {
        console.error(PREFIX, "state read error:", errMsg(loaded.error))
      }
    } catch (e) {
      console.error(PREFIX, "state read error:", errMsg(e))
    }

    let events = []
    let eventsBytes = 0
    let eventsArchived = 0
    const eventsLoadStarted = Date.now()
    try {
      const logInfo = await readEventLogs(files.events)
      events = logInfo.events
      eventsBytes = logInfo.bytes
      eventsArchived = logInfo.archived
    } catch (e) {
      console.error(PREFIX, "events read error:", errMsg(e))
    }
    const eventsLoadMs = Date.now() - eventsLoadStarted
    const optLogLimit = Number(ctx.options && ctx.options.maxEventLogBytes)
    const eventLogLimit = Number.isFinite(optLogLimit) && optLogLimit >= 256 ? Math.floor(optLogLimit) : EVENT_LOG_MAX_BYTES

    let runtime = rebuildRuntime(events)
    let stopped = !config.enabled
    let lastEventAt = 0
    // sessionID -> { rootID, isRoot, arm, experimentId, parallel, final }
    const sessionMeta = new Map()
    const observedSessions = new Set()
    for (const ev of events) {
      if (!ev || typeof ev !== "object") continue
      if (typeof ev.t === "number") lastEventAt = Math.max(lastEventAt, ev.t)
      if (ev.type === "session.created" && typeof ev.sessionID === "string") {
        const s = runtime.sessions[ev.sessionID]
        sessionMeta.set(ev.sessionID, {
          rootID: ev.sessionID,
          isRoot: true,
          arm: s?.arm ?? (ev.arm === "B" ? "B" : "A"),
          experimentId: s?.experimentId ?? (ev.experimentId !== undefined ? ev.experimentId : null),
          profile: s?.profile ?? (typeof ev.profile === "string" && ev.profile ? ev.profile : null),
          parallel: !!s?.parallel,
          final: !!s?.final,
        })
      } else if (ev.type === "session.link" && typeof ev.sessionID === "string" && typeof ev.rootID === "string") {
        const root = runtime.sessions[ev.rootID]
        sessionMeta.set(ev.sessionID, {
          rootID: ev.rootID,
          isRoot: false,
          arm: root?.arm ?? (ev.arm === "B" ? "B" : "A"),
          experimentId: root?.experimentId ?? null,
          profile: root?.profile ?? null,
          parallel: false,
          final: false,
        })
      } else if (ev.type === "session.observe" && typeof ev.sessionID === "string") {
        observedSessions.add(ev.sessionID)
      }
    }

    let toggle = { status: "no-tested-plugins" }
    let queue = Promise.resolve()
    let rpcRegistration = null
    let commandRegistration = null
    const pendingSteps = new Map()
    const pendingTools = new Map()

    function parallelInfo() {
      let activeRoots = 0
      let parallelActive = 0
      for (const [, m] of sessionMeta.entries()) {
        if (!m.isRoot || m.final) continue
        activeRoots += 1
        if (m.parallel) parallelActive += 1
      }
      return { activeRoots, parallelActive, warning: activeRoots > 1 || parallelActive > 0 }
    }

    /** Все изменения состояния/конфига/отчётов выполняются последовательно (защита от гонок). */
    function enqueue(fn) {
      const run = queue.then(fn, fn)
      queue = run.then(
        () => {},
        () => {},
      )
      return run
    }

    async function syncConfig(arm) {
      if (!config.manageProjectConfig) {
        toggle = { status: "disabled" }
        return toggle
      }
      const ocDir = path.join(projectDir, ".opencode")
      const file = path.join(ocDir, "opencode.jsonc")
      let cur = null
      try {
        cur = await readText(file)
      } catch (e) {
        toggle = { status: "error", file, message: errMsg(e) }
        return toggle
      }
      const kind = classifyProjectConfig(cur)
      if (kind === "foreign") {
        toggle = { status: "foreign", file }
        return toggle
      }
      const noTested = !config.testedPlugins.length
      const want = expectedManagedConfig(arm, config)
      if (cur === want) {
        toggle = { status: noTested ? "no-tested-plugins" : "unchanged", file, arm }
        return toggle
      }
      // Плечо A при отсутствии файла — это и есть стандартная конфигурация: создавать файл не нужно.
      if (cur === null && arm === "A") {
        toggle = { status: noTested ? "no-tested-plugins" : "unchanged", file, arm }
        return toggle
      }
      try {
        await fs.mkdir(ocDir, { recursive: true })
        await writeFileWithBackup(file, want)
        toggle = { status: "written", file, arm }
      } catch (e) {
        toggle = { status: "error", file, message: errMsg(e) }
      }
      return toggle
    }

    async function saveState(at = Date.now()) {
      state.updatedAt = at
      await writeFileWithBackup(files.state, JSON.stringify(state, null, 2))
    }

    async function rawAppend(ev) {
      events.push(ev)
      const line = JSON.stringify(ev) + "\n"
      const lineBytes = Buffer.byteLength(line, "utf8")
      try {
        if (eventsBytes > 0 && eventsBytes + lineBytes > eventLogLimit) {
          const archive = await rotateEventLog(files.events)
          eventsArchived += 1
          eventsBytes = 0
          console.log(PREFIX, "event log rotated:", path.basename(archive))
        }
      } catch (e) {
        console.error(PREFIX, "event log rotate error:", errMsg(e))
      }
      await fs.appendFile(files.events, line, "utf8")
      eventsBytes += lineBytes
    }

    async function appendEvent(ev) {
      lastEventAt = Math.max(lastEventAt, Number(ev && ev.t) || 0)
      await rawAppend(ev)
      applyEvent(runtime, ev)
    }

    async function writeOutputs(at = Date.now()) {
      const tasks = finalizedTasks(runtime)
      const sessions = allSessionRows(runtime)
      const jsonl = (rows) => (rows.length ? rows.map((r) => JSON.stringify(r)).join("\n") + "\n" : "")
      const report = buildReport({ config, state, runtime, generatedAt: at, projectDir, version: VERSION, toggle, configError })
      await writeAtomic(files.tasks, jsonl(tasks))
      await writeAtomic(files.sessions, jsonl(sessions))
      await writeAtomic(files.report, report.markdown)
      await writeAtomic(files.summary, JSON.stringify(report.summary, null, 2))
      return report
    }

    async function readUserConfigObject() {
      const raw = await readText(cfgFile)
      if (raw == null) return {}
      try {
        const obj = parseJsonc(raw)
        return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : {}
      } catch {
        return {}
      }
    }

    async function writeUserConfigObject(obj) {
      await writeFileWithBackup(cfgFile, JSON.stringify(obj, null, 2) + "\n")
    }

    function activeRootIDs(excludeID) {
      const out = []
      for (const [sid, m] of sessionMeta.entries()) {
        if (m.isRoot && !m.final && sid !== excludeID) out.push(sid)
      }
      return out
    }

    async function markParallel(ids, at) {
      for (const id of ids) {
        const m = sessionMeta.get(id)
        if (!m || m.parallel) continue
        m.parallel = true
        await appendEvent({ t: at, type: "session.parallel", sessionID: id })
      }
    }

    async function observeSession(sessionID, sessionArm, at) {
      let activeTested = null
      let armCheck = "unknown"
      try {
        const list = await ctx.plugin.list()
        activeTested = activeTestedPlugins(list, config.testedPlugins)
        armCheck = "ok"
      } catch {
        activeTested = null
        armCheck = "unknown"
      }
      let armMismatch = false
      if (armCheck === "ok") {
        const expected = new Set(config.testedPlugins.map(packageName).filter(Boolean))
        const active = new Set(activeTested)
        armMismatch = sessionArm === "B" ? [...expected].some((p) => !active.has(p)) : active.size > 0
        armCheck = armMismatch ? "mismatch" : "ok"
      }
      observedSessions.add(sessionID)
      await appendEvent({ t: at, type: "session.observe", sessionID, arm: sessionArm, armMismatch, armCheck, activeTested })
    }

    async function onRootIdle(sessionID, at) {
      const m = sessionMeta.get(sessionID)
      if (!m || !m.isRoot) return
      const s = runtime.sessions[sessionID]
      if (!s || s.openTask < 0) return
      await appendEvent({ t: at, type: "session.final", sessionID })
      m.final = true
      if (config.testedPlugins.length && s.experimentId === state.experimentId) {
        state = addBlockTasks(state, config, 1, at)
      }
      await saveState(at)
      await writeOutputs(at)
    }

    async function closeActiveRoots(at) {
      const ids = []
      for (const [sid, m] of sessionMeta.entries()) {
        if (m.isRoot && !m.final) ids.push(sid)
      }
      for (const id of ids) await onRootIdle(id, at)
    }

    async function collectActual() {
      try {
        const list = await ctx.plugin.list()
        return computeActualState(list, config, state.arm)
      } catch (e) {
        return { arm: state.arm, known: false, expectedTested: [], activeTested: [], matched: false, missing: [], unexpected: [], error: errMsg(e) }
      }
    }

    function pct(value, max) {
      return max > 0 ? Math.max(0, Math.min(100, Math.round(((Number(value) || 0) / max) * 100))) : 0
    }

    async function statusPayload(at = Date.now()) {
      const report = buildReport({ config, state, runtime, generatedAt: at, projectDir, version: VERSION, toggle, configError })
      const s = report.summary
      const actual = await collectActual()
      return {
        ok: true,
        version: VERSION,
        rpcVersion: RPC_VERSION,
        dataVersion: DATA_VERSION,
        projectDir,
        dataDir: dir,
        reportPath: files.report,
        summaryPath: files.summary,
        enabled: config.enabled,
        paused: config.paused,
        stopped,
        collecting: config.enabled && !config.paused,
        config: {
          enabled: config.enabled,
          testedPlugins: [...config.testedPlugins],
          blockTokens: config.blockTokens,
          blockTasks: config.blockTasks,
          switchEveryMinutes: config.switchEveryMinutes,
          startArm: config.startArm,
          manageProjectConfig: config.manageProjectConfig,
          promptPreviewChars: config.promptPreviewChars,
          paused: config.paused,
          profile: config.profile,
          profiles: { ...config.profiles },
          pricing: { ...config.pricing },
        },
        experiment: {
          id: state.experimentId,
          startedAt: state.experimentStartedAt,
          observeOnly: !config.testedPlugins.length,
          testedPlugins: [...config.testedPlugins],
          profile: config.profile || null,
        },
        arm: state.arm,
        switches: state.switches,
        lastSwitchAt: state.lastSwitchAt,
        block: {
          index: state.blockIndex,
          tokens: state.tokensInBlock,
          blockTokens: config.blockTokens,
          tasks: state.tasksInBlock || 0,
          blockTasks: config.blockTasks,
          tokensPct: pct(state.tokensInBlock, config.blockTokens),
          tasksPct: config.blockTasks > 0 ? pct(state.tasksInBlock, config.blockTasks) : 0,
        },
        toggle,
        configError,
        lastEventAt,
        now: at,
        actual,
        parallel: parallelInfo(),
        schedule: {
          everyMinutes: config.switchEveryMinutes,
          nextSwitchAt: nextTimeSwitchAt(state, config),
        },
        diagnostics: {
          eventsInMemory: events.length,
          eventsLoadMs,
          eventsBytes,
          eventsArchived,
          eventLogLimitBytes: eventLogLimit,
          lastEventAt,
          compatibility: "OpenCode V2 2.5+/2.6 (internal events)",
        },
        readiness: s.readiness,
        warnings: s.warnings,
        summary: s,
      }
    }

    async function statusText() {
      const p = await statusPayload()
      const s = p.summary
      const armLabel = p.arm === "A" ? "A — стандартная работа, без проверяемых плагинов" : "B — стандартная работа + проверяемые плагины"
      const tested = p.config.testedPlugins.length ? p.config.testedPlugins.join(", ") : "не заданы (только наблюдение)"
      const excluded = s.tasksExcluded.mismatch + s.tasksExcluded.unknown + s.tasksExcluded.parallel
      const parallel = parallelInfo()
      const out = [
        `AB Lab v${VERSION} · проект ${path.basename(projectDir)} · эксперимент ${p.experiment.id || "— (наблюдение)"}${p.config.profile ? " · профиль " + p.config.profile : ""}`,
        `Следующее плечо: ${armLabel} · блок №${p.block.index + 1} · ${fmtInt(p.block.tokens)} / ${fmtInt(p.block.blockTokens)} токенов · ${p.block.tasks} / ${p.block.blockTasks > 0 ? p.block.blockTasks : "∞"} задач · переключений: ${p.switches}`,
        p.schedule.everyMinutes > 0 ? `Переключение по времени: каждые ${p.schedule.everyMinutes} мин${p.schedule.nextSwitchAt ? " (следующее ~" + new Date(p.schedule.nextSwitchAt).toLocaleString() + ")" : ""}` : null,
        `Сбор: ${!p.enabled ? "остановлен" : p.paused ? "пауза" : "активен"} · фактические плагины: ${p.actual.matched ? "совпадают с плечом" : p.actual.known ? "НЕ совпадают с плечом" : "не удалось проверить"}`,
        `Проверяемые плагины (B): ${tested}`,
        `Переключатель конфига: ${p.toggle.status}${p.toggle.status === "foreign" ? " — чужой .opencode/opencode.jsonc, не трогаю" : ""}`,
        `Готовность: ${s.readiness.label} · задач A=${s.arms.A.tasks}, B=${s.arms.B.tasks} · исключено: ${excluded} · данные: ${dir}`,
        parallel.warning ? `ВНИМАНИЕ: сейчас идёт параллельная корневая сессия (${parallel.activeRoots} активных) — её задачи помечаются parallel и не попадут в сравнение.` : null,
        `Отчёт: /ab-report (report.md в папке данных) · оценка задачи: /ab-rate good|bad|1-5 · пауза: /ab-pause · стоп: /ab-stop`,
      ].filter(Boolean)
      return out.join("\n")
    }

    function reportNotice(report) {
      const s = report.summary
      const a = s.arms.A
      const b = s.arms.B
      const excluded = s.tasksExcluded.mismatch + s.tasksExcluded.unknown + s.tasksExcluded.parallel + s.tasksExcluded.otherExperiment
      const lines = [
        `AB Lab: отчёт обновлён · ${files.report}`,
        `Эксперимент ${s.experimentId || "— (наблюдение)"} · готовность: ${s.readiness.label}`,
        `Задач в сравнении: A=${a.tasks}, B=${b.tasks} (исключено ${excluded}) · токенов на задачу: A=${fmtInt(a.avgTokensPerTask)}, B=${fmtInt(b.avgTokensPerTask)} · свежие: A=${fmtInt(a.avgFreshPerTask)}, B=${fmtInt(b.avgFreshPerTask)}`,
      ]
      if (s.warnings.length) lines.push(`Предупреждений: ${s.warnings.length} (см. report.md, раздел 1)`)
      return lines.join("\n")
    }

    async function handleEvent(event) {
      if (stopped || config.paused) return
      const type = event && event.type
      const data = (event && event.data) || {}
      const at = typeof (event && event.created) === "number" ? event.created : Date.now()
      lastEventAt = Math.max(lastEventAt, at)

      if (type === "session.created") {
        const id = data.sessionID
        if (typeof id !== "string" || !id || sessionMeta.has(id)) return
        // События сессий приходят от всех открытых проектов: этот экземпляр плагина ведёт только свою папку.
        if (!sessionBelongsToProject(data, projectDir)) return
        const parentID = typeof data.parentID === "string" ? data.parentID : null
        if (parentID) {
          const parent = sessionMeta.get(parentID)
          if (!parent) return
          const rootID = parent.rootID
          const root = runtime.sessions[rootID]
          const arm = root?.arm ?? parent.arm
          const experimentId = root?.experimentId ?? state.experimentId ?? null
          const profile = root?.profile ?? parent.profile ?? null
          sessionMeta.set(id, { rootID, isRoot: false, arm, experimentId, profile, parallel: false, final: false })
          await rawAppend({ t: at, type: "session.link", sessionID: id, rootID, arm, experimentId, profile })
          return
        }
        // Новая корневая сессия: при необходимости переключаем плечо и проектный конфиг ДО её первого хода.
        if (needsRotation(state, config, at)) {
          const rot = rotateArm(state, config, at)
          state = rot.state
          await saveState(at)
          if (rot.switched) {
            await appendEvent({
              t: at,
              type: "arm.switch",
              from: rot.from,
              to: rot.to,
              blockIndex: state.blockIndex,
              tokensSpent: rot.tokensSpent,
              tasksSpent: rot.tasksSpent,
              arm: rot.to,
              experimentId: state.experimentId,
              reason: rot.reason,
            })
            if (config.enabled) await syncConfig(state.arm)
          }
        } else if (config.testedPlugins.length) {
          await syncConfig(state.arm)
        }
        const others = activeRootIDs(id)
        let parallel = false
        if (others.length) {
          parallel = true
          await markParallel(others, at)
        }
        const arm = state.arm
        const experimentId = state.experimentId ?? null
        const profile = config.profile || null
        sessionMeta.set(id, { rootID: id, isRoot: true, arm, experimentId, profile, parallel, final: false })
        await appendEvent({
          t: at,
          type: "session.created",
          sessionID: id,
          rootID: id,
          parentID: null,
          experimentId,
          profile,
          parallel,
          directory: (data.location && data.location.directory) || projectDir,
          title: typeof data.title === "string" ? data.title : null,
          agent: typeof data.agent === "string" ? data.agent : null,
          model: modelLabel(data.model),
          arm,
        })
        return
      }

      // Конец хода агента в OpenCode V2 (2.5+/2.6): execution.succeeded / failed / interrupted.
      // session.status и session.idle оставлены как запасной вариант для других сборок.
      if (type === "session.execution.succeeded" || type === "session.execution.failed" || type === "session.execution.interrupted") {
        if (typeof data.sessionID === "string") await onRootIdle(data.sessionID, at)
        return
      }
      if (type === "session.status") {
        const st = data.status && data.status.type
        if (st === "idle" && typeof data.sessionID === "string") await onRootIdle(data.sessionID, at)
        return
      }
      if (type === "session.idle") {
        if (typeof data.sessionID === "string") await onRootIdle(data.sessionID, at)
        return
      }
      if (type === "session.deleted") {
        const id = data.sessionID
        if (typeof id !== "string") return
        const m = sessionMeta.get(id)
        if (m && m.isRoot) await onRootIdle(id, at)
        sessionMeta.delete(id)
        return
      }

      if (type === "session.inbox.enqueued") {
        const item = data.item
        if (!item || item.type !== "user" || typeof data.sessionID !== "string") return
        const m = sessionMeta.get(data.sessionID)
        if (!m || !m.isRoot) return
        const text = typeof (item.payload && item.payload.text) === "string" ? item.payload.text : ""
        if (!text.trim()) return
        if (m.final) {
          m.final = false
          const others = activeRootIDs(data.sessionID)
          if (others.length) await markParallel([data.sessionID, ...others], at)
          if (m.experimentId !== (state.experimentId ?? null)) {
            // сессия из прошлого эксперимента продолжается — её задачи не попадут в текущее сравнение
          }
        }
        if (config.testedPlugins.length && !observedSessions.has(data.sessionID)) {
          await observeSession(data.sessionID, m.arm, at)
        }
        await appendEvent({
          t: at,
          type: "prompt",
          sessionID: data.sessionID,
          arm: m.arm,
          experimentId: m.experimentId,
          profile: m.profile ?? null,
          promptHash: promptHashFor(text),
          preview: makePromptPreview(text, config.promptPreviewChars),
          chars: text.length,
        })
        return
      }

      if (type === "session.step.started") {
        if (typeof data.assistantMessageID === "string") {
          pendingSteps.set(data.assistantMessageID, {
            t: typeof data.started === "number" ? data.started : at,
            model: modelLabel(data.model),
            agent: typeof data.agent === "string" ? data.agent : null,
          })
          if (pendingSteps.size > 500) pendingSteps.delete(pendingSteps.keys().next().value)
        }
        return
      }

      if (type === "session.step.ended" || type === "session.step.failed") {
        const sid = data.sessionID
        if (typeof sid !== "string") return
        const m = sessionMeta.get(sid)
        if (!m) return
        const failed = type === "session.step.failed"
        const key = typeof data.assistantMessageID === "string" ? data.assistantMessageID : ""
        const p = key ? pendingSteps.get(key) : undefined
        if (key) pendingSteps.delete(key)
        const tk = tokenFields(data.tokens)
        await appendEvent({
          t: at,
          type: "step",
          sessionID: m.rootID,
          sub: !m.isRoot,
          arm: m.arm,
          input: tk.input,
          output: tk.output,
          reasoning: tk.reasoning,
          cacheRead: tk.cacheRead,
          cacheWrite: tk.cacheWrite,
          cost: num(data.cost),
          latencyMs: p ? Math.max(0, at - p.t) : 0,
          model: p?.model ?? null,
          agent: p?.agent ?? null,
          error: failed,
          finish: typeof data.finish === "string" ? data.finish : null,
        })
        if (config.testedPlugins.length) {
          state = addBlockTokens(state, config, sumTokens(tk), at)
          await saveState(at)
        }
        return
      }

      if (type === "session.tool.input.started") {
        if (typeof data.id === "string" && typeof data.sessionID === "string") {
          const name = typeof data.name === "string" && data.name.trim() ? data.name.trim() : "?"
          const started = typeof data.started === "number" && data.started > 0 ? data.started : at
          const key = `${data.sessionID}:${data.id}`
          const inputBytes = toolInputBytes.has(key) ? toolInputBytes.get(key) : byteLengthOf(data.input ?? data.args ?? null)
          pendingTools.set(key, { name, t: started, inputBytes })
          if (pendingTools.size > 500) pendingTools.delete(pendingTools.keys().next().value)
        }
        return
      }
      if (type === "session.tool.success" || type === "session.tool.failed") {
        const m = sessionMeta.get(data.sessionID)
        if (!m || typeof data.id !== "string") return
        const key = `${data.sessionID}:${data.id}`
        const pending = pendingTools.get(key)
        const hookedInputBytes = toolInputBytes.get(key)
        const name = (pending && pending.name) || (typeof data.name === "string" ? data.name : typeof data.tool === "string" ? data.tool : "?")
        const inputBytes = hookedInputBytes !== undefined ? hookedInputBytes : pending && pending.inputBytes ? pending.inputBytes : 0
        const durationMs = pending && pending.t ? Math.max(0, at - pending.t) : 0
        pendingTools.delete(key)
        toolInputBytes.delete(key)
        await appendEvent({
          t: at,
          type: "tool",
          sessionID: m.rootID,
          sub: !m.isRoot,
          name,
          chars: contentChars(data.content),
          bytes: contentBytes(data.content),
          inputBytes,
          durationMs,
          ok: type === "session.tool.success",
        })
        return
      }

      if (type === "session.compaction.ended") {
        const m = sessionMeta.get(data.sessionID)
        if (!m) return
        await appendEvent({ t: at, type: "compaction", sessionID: m.rootID, sub: !m.isRoot })
        return
      }

      if (type === "session.usage.recorded") {
        const source = data.source
        if (source !== "title" && source !== "compaction") return
        const m = sessionMeta.get(data.sessionID)
        if (!m) return
        await appendEvent({ t: at, type: "aux", sessionID: m.rootID, source, tokens: sumTokens(tokenFields(data.tokens)), cost: num(data.cost) })
      }
    }

    let eventsActivated = false
    async function activateEvents() {
      if (eventsActivated) return
      eventsActivated = true
      const backlog = earlyEvents.splice(0, earlyEvents.length)
      const backlogDone = backlog.length
        ? enqueue(async () => {
            for (const event of backlog) {
              try {
                await handleEvent(event)
              } catch (e) {
                console.error(PREFIX, "event error:", errMsg(e))
              }
            }
          })
        : Promise.resolve()
      eventSink = (event) => {
        void enqueue(() => handleEvent(event)).catch((e) => console.error(PREFIX, "event error:", errMsg(e)))
      }
      await backlogDone
    }
    await activateEvents()

    async function applyConfigUpdate(next, at = Date.now()) {
      const prevExp = state.experimentId ?? experimentIdFor(config)
      const nextExp = experimentIdFor(next)
      const wasStopped = stopped
      config = next
      configError = null
      stopped = !config.enabled
      if (nextExp !== prevExp) {
        // Смена набора/версий плагинов = новый эксперимент: активные сессии помечаем как параллельные (недостоверные).
        const activeIDs = []
        for (const [sid, m] of sessionMeta.entries()) if (m.isRoot && !m.final) activeIDs.push(sid)
        await markParallel(activeIDs, at)
        state = initialState(config, at)
        await rawAppend({ t: at, type: "experiment.start", experimentId: nextExp, testedPlugins: [...config.testedPlugins], profile: config.profile || null, arm: state.arm })
        await syncConfig(state.arm)
        await saveState(at)
        await writeOutputs(at)
        return
      }
      if (!config.enabled) {
        await closeActiveRoots(at)
        await rawAppend({ t: at, type: "experiment.stop", experimentId: state.experimentId })
        await syncConfig("A")
        await saveState(at)
        await writeOutputs(at)
        return
      }
      if (wasStopped && config.enabled) {
        await syncConfig(state.arm)
        await saveState(at)
        await writeOutputs(at)
        return
      }
      if (config.testedPlugins.length) await syncConfig(state.arm)
      await saveState(at)
    }

    async function updateConfigFromPatch(patch, at = Date.now()) {
      const p = patch && typeof patch === "object" ? patch : {}
      const clean = {}
      if (Array.isArray(p.testedPlugins)) clean.testedPlugins = p.testedPlugins.filter((x) => typeof x === "string").map((x) => x.trim()).filter(Boolean)
      if (p.blockTokens !== undefined) clean.blockTokens = Number(p.blockTokens)
      if (p.blockTasks !== undefined) clean.blockTasks = Number(p.blockTasks)
      if (p.switchEveryMinutes !== undefined) clean.switchEveryMinutes = Number(p.switchEveryMinutes)
      if (p.startArm === "A" || p.startArm === "B") clean.startArm = p.startArm
      if (typeof p.manageProjectConfig === "boolean") clean.manageProjectConfig = p.manageProjectConfig
      if (typeof p.paused === "boolean") clean.paused = p.paused
      if (typeof p.enabled === "boolean") clean.enabled = p.enabled
      if (p.promptPreviewChars !== undefined) clean.promptPreviewChars = Number(p.promptPreviewChars)
      if (typeof p.profile === "string") clean.profile = p.profile
      if (p.pricing !== undefined) clean.pricing = p.pricing
      const cur = await readUserConfigObject()
      const merged = { ...cur, ...clean }
      for (const k of Object.keys(merged)) if (merged[k] === undefined) delete merged[k]
      let next = normalizeConfig(merged)
      if (next.profile) {
        // Именованный профиль запоминает свой набор плагинов; история задач остаётся в events.jsonl.
        const profiles = { ...next.profiles, [next.profile]: [...next.testedPlugins] }
        merged.profiles = profiles
        next = normalizeConfig(merged)
      }
      await writeUserConfigObject(merged)
      if (next.paused && !config.paused) await closeActiveRoots(at)
      await applyConfigUpdate(next, at)
      return statusPayload(at)
    }

    async function setPaused(paused, at = Date.now()) {
      if (config.paused === paused) return
      if (paused) await closeActiveRoots(at)
      const cur = await readUserConfigObject()
      const merged = { ...cur, paused: !!paused }
      await writeUserConfigObject(merged)
      config = normalizeConfig(merged)
      await saveState(at)
      await writeOutputs(at)
    }

    async function stopExperiment(at = Date.now()) {
      await closeActiveRoots(at)
      await rawAppend({ t: at, type: "experiment.stop", experimentId: state.experimentId, testedPlugins: [...config.testedPlugins] })
      const cur = await readUserConfigObject()
      const merged = { ...cur, enabled: false }
      await writeUserConfigObject(merged)
      config = normalizeConfig(merged)
      stopped = true
      await syncConfig("A")
      await saveState(at)
      await writeOutputs(at)
    }

    async function forceSwitch(at = Date.now(), target) {
      if (!config.testedPlugins.length) throw new Error("Проверяемые плагины не заданы — переключать нечего.")
      if (stopped) throw new Error("Сбор остановлен — сначала возобновите эксперимент.")
      if (config.paused) throw new Error("Измерения на паузе — сначала продолжите сбор.")
      const from = state.arm
      const requested = target === "A" || target === "B" ? target : null
      const to = requested || otherArm(from)
      if (to === from) {
        const payload = await statusPayload(at)
        return { ...payload, arm: to, switched: false }
      }
      await closeActiveRoots(at)
      const tokensSpent = state.tokensInBlock
      const tasksSpent = state.tasksInBlock || 0
      state = { ...state, arm: to, blockIndex: state.blockIndex + 1, tokensInBlock: 0, tasksInBlock: 0, switches: state.switches + 1, lastSwitchAt: at, updatedAt: at }
      await appendEvent({
        t: at,
        type: "arm.switch",
        from,
        to,
        blockIndex: state.blockIndex,
        tokensSpent,
        tasksSpent,
        arm: to,
        experimentId: state.experimentId,
        forced: true,
        reason: "manual",
      })
      await syncConfig(to)
      await saveState(at)
      await writeOutputs(at)
      return { ...(await statusPayload(at)), arm: to, switched: true }
    }

    async function rateLastTask(value, at = Date.now()) {
      const rating = normalizeRating(value)
      if (rating === null) throw new Error("Оценка должна быть good, bad или числом 1–5.")
      const task = latestFinalizedTask(runtime, state.experimentId)
      if (!task) throw new Error("Нет завершённых задач для оценки.")
      await appendEvent({ t: at, type: "rate", taskID: task.id, rating, experimentId: state.experimentId })
      await writeOutputs(at)
      return { task, rating }
    }

    const sendNotice = async (sessionID, text) => {
      try {
        await ctx.session.synthetic({ sessionID, text })
      } catch (e) {
        console.error(PREFIX, "synthetic failed:", errMsg(e))
      }
    }

    // ---------- RPC для GUI (OpenCode Desktop, capability server-rpc у GUI-части) ----------

    const rpcHandlers = {
      async status() {
        return enqueue(() => statusPayload())
      },
      async report() {
        return enqueue(async () => {
          const at = Date.now()
          const report = await writeOutputs(at)
          return {
            ok: true,
            version: VERSION,
            generatedAt: at,
            markdown: report.markdown,
            aiPrompt: AI_ANALYSIS_PROMPT,
            summary: report.summary,
            reportPath: files.report,
            summaryPath: files.summary,
            dataDir: dir,
          }
        })
      },
      async saveConfig(input) {
        return enqueue(() => updateConfigFromPatch(input && typeof input === "object" ? input : {}))
      },
      async pause(input) {
        return enqueue(async () => {
          const at = Date.now()
          await setPaused(!!(input && input.paused), at)
          return statusPayload(at)
        })
      },
      async rate(input) {
        return enqueue(async () => {
          const at = Date.now()
          const res = await rateLastTask(input && input.rating, at)
          const payload = await statusPayload(at)
          return { ...payload, ratedTask: res.task.id, rating: res.rating }
        })
      },
      async switchArm(input) {
        return enqueue(() => {
          const arm = input && typeof input === "object" ? input.arm : undefined
          if (arm !== undefined && arm !== "A" && arm !== "B") throw new Error("Плечо должно быть A или B.")
          return forceSwitch(Date.now(), arm)
        })
      },
      async stopExperiment() {
        return enqueue(async () => {
          const at = Date.now()
          await stopExperiment(at)
          return statusPayload(at)
        })
      },
    }

    try {
      rpcRegistration = await ctx.rpc.register(AbLabRpc, rpcHandlers)
    } catch (e) {
      console.error(PREFIX, "rpc register failed:", errMsg(e))
    }

    // ---------- команды TUI ----------

    commandRegistration = await ctx.command.transform((editor) => {
      editor.add({
        name: "ab-status",
        description: "AB Lab: текущее плечо, прогресс блока токенов/задач, готовность данных и число замеров",
        async execute({ sessionID }) {
          try {
            await sendNotice(sessionID, await enqueue(() => statusText()))
          } catch (e) {
            console.error(PREFIX, "status error:", errMsg(e))
            await sendNotice(sessionID, `AB Lab: не удалось получить статус: ${errMsg(e)}`)
          }
        },
      })
      editor.add({
        name: "ab-report",
        description: "AB Lab: пересобрать report.md и показать краткий итог",
        async execute({ sessionID }) {
          try {
            const report = await enqueue(async () => writeOutputs())
            await sendNotice(sessionID, reportNotice(report))
          } catch (e) {
            console.error(PREFIX, "report error:", errMsg(e))
            await sendNotice(sessionID, `AB Lab: не удалось собрать отчёт: ${errMsg(e)}`)
          }
        },
      })
      editor.add({
        name: "ab-rate",
        description: "AB Lab: оценить последнюю завершённую задачу — /ab-rate good | bad | 1-5",
        async execute({ sessionID, prompt }) {
          try {
            const raw = String((prompt && prompt.text) || "").trim()
            const token = raw.split(/\s+/).filter(Boolean).pop() || ""
            const res = await enqueue(() => rateLastTask(token))
            await sendNotice(sessionID, `AB Lab: задача ${res.task.id} оценена: ${res.rating}. Оценка войдёт в отчёт (задачи: good/bad/1–5).`)
          } catch (e) {
            await sendNotice(sessionID, `AB Lab: ${errMsg(e)} Используйте /ab-rate good | bad | 1-5.`)
          }
        },
      })
      editor.add({
        name: "ab-pause",
        description: "AB Lab: приостановить или продолжить измерения (плечо и конфиг не меняются)",
        async execute({ sessionID }) {
          try {
            const was = config.paused
            await enqueue(async () => {
              const at = Date.now()
              await setPaused(!was, at)
            })
            await sendNotice(sessionID, `AB Lab: ${!was ? "измерения приостановлены (плечо и проектный конфиг не меняются)" : "измерения возобновлены"}.`)
          } catch (e) {
            await sendNotice(sessionID, `AB Lab: не удалось изменить паузу: ${errMsg(e)}`)
          }
        },
      })
      editor.add({
        name: "ab-stop",
        description: "AB Lab: остановить эксперимент и вернуть управляемый проектный конфиг в стандартное состояние (плечо A)",
        async execute({ sessionID }) {
          try {
            await enqueue(async () => {
              const at = Date.now()
              await stopExperiment(at)
            })
            await sendNotice(sessionID, "AB Lab: эксперимент остановлен (enabled=false), управляемый проектный конфиг возвращён в стандартное состояние — плечо A, без проверяемых плагинов.")
          } catch (e) {
            await sendNotice(sessionID, `AB Lab: не удалось остановить эксперимент: ${errMsg(e)}`)
          }
        },
      })
    })

    if (config.enabled) {
      await syncConfig(state.arm).catch((e) => console.error(PREFIX, "sync error:", errMsg(e)))
      if (events.length) await writeOutputs().catch((e) => console.error(PREFIX, "report error:", errMsg(e)))
      console.log(PREFIX, `v${VERSION} loaded for ${projectDir} · arm=${state.arm} · exp=${state.experimentId || "observe"} · data=${dir}`)
    } else {
      await syncConfig("A").catch((e) => console.error(PREFIX, "sync error:", errMsg(e)))
      console.log(PREFIX, `v${VERSION} stopped (enabled=false) for ${projectDir} · managed project config restored to arm A · data=${dir}`)
    }

    return async () => {
      controller.abort()
      try {
        if (rpcRegistration && typeof rpcRegistration.dispose === "function") await rpcRegistration.dispose()
      } catch {
        /* ignore */
      }
      try {
        if (toolHookRegistration && typeof toolHookRegistration.dispose === "function") await toolHookRegistration.dispose()
      } catch {
        /* ignore */
      }
      try {
        if (commandRegistration && typeof commandRegistration.dispose === "function") await commandRegistration.dispose()
      } catch {
        /* ignore */
      }
    }
  },
})
