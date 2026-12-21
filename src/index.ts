// opencode-ab-lab — серверный плагин OpenCode V2 (id: u-ab-lab).
// Наблюдает за сессиями, переключает плечи A/B по блоку токенов (через управляемый
// проектный .opencode/opencode.jsonc) и пишет локальные логи + report.md для ИИ-анализа.
// Сеть не используется. Зависимости: только встроенные модули Node и @opencode/plugin.
import { Plugin } from "@opencode/plugin"
import * as fs from "node:fs/promises"
import * as path from "node:path"
import * as os from "node:os"
import {
  VERSION,
  DEFAULT_CONFIG,
  normalizeConfig,
  parseJsonc,
  projectKey,
  initialState,
  normalizeState,
  addBlockTokens,
  needsRotation,
  rotateArm,
  expectedManagedConfig,
  classifyProjectConfig,
  activeTestedPlugins,
  tokenFields,
  sumTokens,
  modelLabel,
  makePromptPreview,
  contentChars,
  createRuntime,
  applyEvent,
  rebuildRuntime,
  finalizedTasks,
  allSessionRows,
  buildReport,
} from "./core.mjs"

const PREFIX = "[ab-lab]"

function stateRoot(options) {
  if (options && typeof options.stateDir === "string" && options.stateDir) return options.stateDir
  if (process.env.OPENCODE_AB_LAB_DIR) return process.env.OPENCODE_AB_LAB_DIR
  if (process.platform === "win32" && process.env.LOCALAPPDATA) return path.join(process.env.LOCALAPPDATA, "opencode", "opencode-ab-lab")
  const base = process.env.XDG_STATE_HOME || path.join(os.homedir(), ".local", "state")
  return path.join(base, "opencode", "opencode-ab-lab")
}

async function readText(file) {
  try {
    return await fs.readFile(file, "utf8")
  } catch (e) {
    if (e && e.code === "ENOENT") return null
    throw e
  }
}

async function writeAtomic(file, text) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  await fs.writeFile(tmp, text, "utf8")
  try {
    await fs.rename(tmp, file)
  } catch (e) {
    try {
      await fs.writeFile(file, text, "utf8")
    } finally {
      await fs.unlink(tmp).catch(() => {})
    }
  }
}

function fmtInt(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00A0")
}

function num(v) {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : 0
}

export default Plugin.define({
  id: "u-ab-lab",
  async setup(ctx) {
    const projectDir = ctx.location && ctx.location.directory ? ctx.location.directory : process.cwd()
    const cfgFile = path.join(projectDir, ".opencode", "ab-lab.jsonc")

    let config = normalizeConfig(DEFAULT_CONFIG)
    let configError = null
    try {
      const raw = await readText(cfgFile)
      if (raw != null) config = normalizeConfig(parseJsonc(raw))
    } catch (e) {
      configError = String((e && e.message) || e)
      console.error(PREFIX, "config error:", configError)
    }
    if (!config.enabled) {
      console.log(PREFIX, "disabled by .opencode/ab-lab.jsonc")
      return () => {}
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
      const rawState = await readText(files.state)
      if (rawState) state = normalizeState(JSON.parse(rawState), config, now0)
    } catch (e) {
      console.error(PREFIX, "state read error:", (e && e.message) || e)
    }

    let events = []
    try {
      const rawEvents = await readText(files.events)
      if (rawEvents) {
        events = rawEvents
          .split(/\r?\n/)
          .filter(Boolean)
          .flatMap((line) => {
            try {
              return [JSON.parse(line)]
            } catch {
              return []
            }
          })
      }
    } catch (e) {
      console.error(PREFIX, "events read error:", (e && e.message) || e)
    }

    let runtime = rebuildRuntime(events)
    const sessionMeta = new Map() // sessionID -> { rootID, isRoot, arm }
    const observedSessions = new Set()
    for (const ev of events) {
      if (!ev || typeof ev !== "object") continue
      if (ev.type === "session.created" && typeof ev.sessionID === "string") {
        sessionMeta.set(ev.sessionID, { rootID: ev.sessionID, isRoot: true, arm: ev.arm === "B" ? "B" : "A" })
      } else if (ev.type === "session.link" && typeof ev.sessionID === "string" && typeof ev.rootID === "string") {
        sessionMeta.set(ev.sessionID, { rootID: ev.rootID, isRoot: false, arm: runtime.sessions[ev.rootID]?.arm ?? (ev.arm === "B" ? "B" : "A") })
      } else if (ev.type === "session.observe" && typeof ev.sessionID === "string") {
        observedSessions.add(ev.sessionID)
      }
    }

    let toggle = { status: "no-tested-plugins" }

    async function syncConfig(arm) {
      if (!config.manageProjectConfig) {
        toggle = { status: "disabled" }
        return toggle
      }
      if (!config.testedPlugins.length) {
        toggle = { status: "no-tested-plugins" }
        return toggle
      }
      const ocDir = path.join(projectDir, ".opencode")
      const file = path.join(ocDir, "opencode.jsonc")
      let cur = null
      try {
        cur = await readText(file)
      } catch (e) {
        toggle = { status: "error", file, message: String((e && e.message) || e) }
        return toggle
      }
      const kind = classifyProjectConfig(cur)
      if (kind === "foreign") {
        toggle = { status: "foreign", file }
        return toggle
      }
      const want = expectedManagedConfig(arm, config)
      if (cur === want) {
        toggle = { status: "unchanged", file, arm }
        return toggle
      }
      try {
        await fs.mkdir(ocDir, { recursive: true })
        await writeAtomic(file, want)
        toggle = { status: "written", file, arm }
      } catch (e) {
        toggle = { status: "error", file, message: String((e && e.message) || e) }
      }
      return toggle
    }

    async function saveState() {
      state.updatedAt = Date.now()
      await writeAtomic(files.state, JSON.stringify(state, null, 2))
    }

    function rawAppend(ev) {
      events.push(ev)
      return fs.appendFile(files.events, JSON.stringify(ev) + "\n", "utf8")
    }

    async function appendEvent(ev) {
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

    function counts() {
      const tasks = finalizedTasks(runtime)
      const n = { A: 0, B: 0 }
      for (const t of tasks) n[t.arm === "B" ? "B" : "A"] += 1
      return n
    }

    function statusText() {
      const n = counts()
      const armLabel = state.arm === "A" ? "A — без тестовых плагинов" : "B — с тестовыми плагинами"
      const tested = config.testedPlugins.length ? config.testedPlugins.join(", ") : "не заданы (только наблюдение)"
      return [
        `AB Lab v${VERSION} · проект ${path.basename(projectDir)}`,
        `Новое плечо: ${armLabel} · блок №${state.blockIndex + 1} · накоплено ${fmtInt(state.tokensInBlock)} / ${fmtInt(config.blockTokens)} токенов · переключений: ${state.switches}`,
        `Тестовые плагины (B): ${tested}`,
        `Переключатель конфига: ${toggle.status}${toggle.status === "foreign" ? " — чужой .opencode/opencode.jsonc, не трогаю" : ""}`,
        `Задач: A=${n.A}, B=${n.B} · данные: ${dir}`,
        `Отчёт: /ab-report (файл report.md в папке данных)`,
      ].join("\n")
    }

    function reportNotice(report) {
      const s = report.summary
      const a = s.arms.A
      const b = s.arms.B
      const lines = [
        `AB Lab: отчёт обновлён · ${files.report}`,
        `Задач: A=${a.tasks}, B=${b.tasks} · токенов на задачу (среднее): A=${fmtInt(a.avgTokensPerTask)}, B=${fmtInt(b.avgTokensPerTask)} · вывод: ${s.verdict}`,
      ]
      if (s.warnings.length) lines.push(`Предупреждений: ${s.warnings.length} (см. report.md, раздел 1)`)
      return lines.join("\n")
    }

    async function observeSession(sessionID, sessionArm, at) {
      let activeTested = null
      try {
        const list = await ctx.plugin.list()
        activeTested = activeTestedPlugins(list, config.testedPlugins)
      } catch (e) {
        activeTested = null
      }
      let armMismatch = false
      if (activeTested !== null) {
        armMismatch = sessionArm === "B" ? activeTested.length < config.testedPlugins.length : activeTested.length > 0
      }
      observedSessions.add(sessionID)
      await appendEvent({ t: at, type: "session.observe", sessionID, arm: sessionArm, armMismatch, activeTested })
    }

    async function onRootIdle(sessionID, at) {
      const m = sessionMeta.get(sessionID)
      if (!m || !m.isRoot) return
      const s = runtime.sessions[sessionID]
      if (!s || s.openTask < 0) return
      await appendEvent({ t: at, type: "session.final", sessionID })
      await saveState()
      await writeOutputs(at)
    }

    async function handleEvent(event) {
      const type = event && event.type
      const data = (event && event.data) || {}
      const at = typeof (event && event.created) === "number" ? event.created : Date.now()

      if (type === "session.created") {
        const id = data.sessionID
        if (typeof id !== "string" || !id || sessionMeta.has(id)) return
        const parentID = typeof data.parentID === "string" ? data.parentID : null
        if (parentID) {
          const parent = sessionMeta.get(parentID)
          const rootID = parent ? parent.rootID : parentID
          const arm = runtime.sessions[rootID]?.arm ?? (parent ? parent.arm : state.arm)
          sessionMeta.set(id, { rootID, isRoot: false, arm })
          await rawAppend({ t: at, type: "session.link", sessionID: id, rootID, arm })
          return
        }
        // Новая корневая сессия: при необходимости переключаем плечо и проектный конфиг ДО её первого хода.
        if (needsRotation(state, config)) {
          const rot = rotateArm(state, config, at)
          state = rot.state
          await saveState()
          if (rot.switched) {
            await rawAppend({ t: at, type: "arm.switch", from: rot.from, to: rot.to, blockIndex: state.blockIndex, tokensSpent: rot.tokensSpent, arm: rot.to })
            await syncConfig(state.arm)
          }
        } else if (config.testedPlugins.length) {
          await syncConfig(state.arm)
        }
        const arm = state.arm
        sessionMeta.set(id, { rootID: id, isRoot: true, arm })
        await appendEvent({
          t: at,
          type: "session.created",
          sessionID: id,
          rootID: id,
          parentID: null,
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
        if (config.testedPlugins.length && !observedSessions.has(data.sessionID)) {
          await observeSession(data.sessionID, m.arm, at)
        }
        await appendEvent({
          t: at,
          type: "prompt",
          sessionID: data.sessionID,
          arm: m.arm,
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
          await saveState()
        }
        return
      }

      if (type === "session.tool.input.started") {
        if (typeof data.id === "string" && typeof data.sessionID === "string") {
          pendingTools.set(`${data.sessionID}:${data.id}`, typeof data.name === "string" ? data.name : "?")
          if (pendingTools.size > 500) pendingTools.delete(pendingTools.keys().next().value)
        }
        return
      }
      if (type === "session.tool.success" || type === "session.tool.failed") {
        const m = sessionMeta.get(data.sessionID)
        if (!m || typeof data.id !== "string") return
        const key = `${data.sessionID}:${data.id}`
        const name = pendingTools.get(key) ?? (typeof data.name === "string" ? data.name : typeof data.tool === "string" ? data.tool : "?")
        pendingTools.delete(key)
        await appendEvent({
          t: at,
          type: "tool",
          sessionID: m.rootID,
          sub: !m.isRoot,
          name,
          chars: contentChars(data.content),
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

    // Восстановление после перезапуска: незавершённые шаги/инструменты не помним — это допустимо (latency/имя = 0/"?").
    const pendingSteps = new Map()
    const pendingTools = new Map()

    await syncConfig(state.arm).catch((e) => console.error(PREFIX, "sync error:", (e && e.message) || e))
    if (events.length) await writeOutputs().catch((e) => console.error(PREFIX, "report error:", (e && e.message) || e))

    const sendNotice = async (sessionID, text) => {
      try {
        await ctx.session.synthetic({ sessionID, text })
      } catch (e) {
        console.error(PREFIX, "synthetic failed:", (e && e.message) || e)
      }
    }

    await ctx.command.transform((editor) => {
      editor.add({
        name: "ab-status",
        description: "AB Lab: текущее плечо, прогресс блока токенов и число замеров",
        async execute({ sessionID }) {
          await sendNotice(sessionID, statusText())
        },
      })
      editor.add({
        name: "ab-report",
        description: "AB Lab: пересобрать report.md для ИИ-анализа и показать краткий итог",
        async execute({ sessionID }) {
          try {
            const report = await writeOutputs()
            await sendNotice(sessionID, reportNotice(report))
          } catch (e) {
            console.error(PREFIX, "report error:", (e && e.message) || e)
            await sendNotice(sessionID, `AB Lab: не удалось собрать отчёт: ${(e && e.message) || e}`)
          }
        },
      })
    })

    const controller = new AbortController()
    void (async () => {
      try {
        for await (const event of ctx.event.subscribe({ signal: controller.signal })) {
          try {
            await handleEvent(event)
          } catch (e) {
            console.error(PREFIX, "event error:", (e && e.message) || e)
          }
        }
      } catch (e) {
        if (!controller.signal.aborted) console.error(PREFIX, "subscription error:", (e && e.message) || e)
      }
    })()

    console.log(PREFIX, `v${VERSION} loaded for ${projectDir} · arm=${state.arm} · data=${dir}`)
    return () => controller.abort()
  },
})
