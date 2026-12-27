// ab-lab MCP server (stdio, JSON-RPC 2.0, no dependencies).
// Exposes AB Lab RPC methods as MCP tools for AI clients (OpenCode and others).
import readline from "node:readline"
import path from "node:path"
import { rpcCall } from "./rpc-client.mjs"
import { readVersion } from "./meta.mjs"

export const MCP_SERVER_NAME = "ab-lab-mcp"

const PROJECT_PROP = {
  type: "string",
  description:
    "Абсолютный путь к папке проекта OpenCode. Если не указан — env AB_LAB_PROJECT или текущая папка процесса MCP. В OpenCode передавайте папку проекта явно.",
}
const JSON_FLAG = { type: "boolean", description: "Вернуть также полный markdown-отчёт report.md" }

export const MCP_TOOLS = [
  {
    name: "ab_lab_status",
    description:
      "Статус AB Lab для проекта: текущее плечо A/B (A — стандартная работа без проверяемых плагинов, B — стандартная работа + проверяемые плагины), прогресс блока по токенам и задачам, фактические загруженные плагины (совпадают ли с плечом), номер эксперимента, готовность данных и предупреждения.",
    inputSchema: { type: "object", properties: { project: PROJECT_PROP }, additionalProperties: false },
  },
  {
    name: "ab_lab_report",
    description:
      "Пересобрать и вернуть отчёт A/B по текущему эксперименту: сводка A vs B (задачи, токены/задачу, свежие токены, кэш, время, ошибки, оценки качества), разница B−A, разбивка по моделям, исключённые задачи и предупреждения. markdown=true возвращает полный report.md с таблицей задач и готовым промтом для ИИ-анализа.",
    inputSchema: { type: "object", properties: { project: PROJECT_PROP, markdown: JSON_FLAG }, additionalProperties: false },
  },
  {
    name: "ab_lab_config_get",
    description: "Показать текущие настройки эксперимента AB Lab для проекта: список проверяемых плагинов (плечо B), blockTokens, blockTasks, startArm, paused, enabled и текущее состояние.",
    inputSchema: { type: "object", properties: { project: PROJECT_PROP }, additionalProperties: false },
  },
  {
    name: "ab_lab_config_set",
    description:
      "Изменить настройки эксперимента AB Lab (записывает .opencode/ab-lab.jsonc в проекте). testedPlugins — спецификации проверяемых плагинов OpenCode V2 для плеча B (например [\"opencode-dcp@2.0.6\"]; пустой список — только наблюдение за плечом A). Смена списка или версии плагина начинает новый эксперимент. blockTasks — порог переключения плеча по завершённым корневым задачам (0 — выключить); blockTokens — порог по токенам; startArm — стартовое плечо.",
    inputSchema: {
      type: "object",
      properties: {
        project: PROJECT_PROP,
        testedPlugins: { type: "array", items: { type: "string" }, maxItems: 50, description: "npm-спецификации плагинов для плеча B (OpenCode V2, на @opencode/plugin)" },
        blockTokens: { type: "integer", minimum: 1000, maximum: 1000000000 },
        blockTasks: { type: "integer", minimum: 0, maximum: 1000 },
        switchEveryMinutes: { type: "integer", minimum: 0, maximum: 10080, description: "Переключение A/B по времени на границе новой корневой сессии, минут; 0 — выключено" },
        profile: { type: "string", maxLength: 64, description: "Имя профиля для набора плагинов (история по профилям сохраняется)" },
        pricing: {
          type: "object",
          description: "Тариф для оценки стоимости, $ за 1M токенов: input, output, cacheRead, cacheWrite; 0 — выключить оценку",
          properties: {
            input: { type: "number", minimum: 0, maximum: 1000000 },
            output: { type: "number", minimum: 0, maximum: 1000000 },
            cacheRead: { type: "number", minimum: 0, maximum: 1000000 },
            cacheWrite: { type: "number", minimum: 0, maximum: 1000000 },
          },
          additionalProperties: false,
        },
        startArm: { type: "string", enum: ["A", "B"] },
        promptPreviewChars: { type: "integer", minimum: 0, maximum: 300 },
        manageProjectConfig: { type: "boolean" },
        paused: { type: "boolean" },
        enabled: { type: "boolean" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "ab_lab_pause",
    description: "Приостановить измерения AB Lab (paused=true): новые события не записываются, плечо и проектный конфиг не меняются.",
    inputSchema: { type: "object", properties: { project: PROJECT_PROP }, additionalProperties: false },
  },
  {
    name: "ab_lab_resume",
    description: "Продолжить измерения AB Lab после паузы (paused=false).",
    inputSchema: { type: "object", properties: { project: PROJECT_PROP }, additionalProperties: false },
  },
  {
    name: "ab_lab_start",
    description: "Запустить/возобновить сбор после остановки эксперимента (enabled=true).",
    inputSchema: { type: "object", properties: { project: PROJECT_PROP }, additionalProperties: false },
  },
  {
    name: "ab_lab_stop",
    description:
      "Остановить эксперимент AB Lab (enabled=false) и вернуть управляемый проектный .opencode/opencode.jsonc в стандартное состояние (плечо A, без проверяемых плагинов). Эксперимент остаётся в истории.",
    inputSchema: { type: "object", properties: { project: PROJECT_PROP }, additionalProperties: false },
  },
  {
    name: "ab_lab_rate",
    description: "Оценить качество результата последней завершённой задачи (good, bad или 1–5). Оценка попадает в отчёт рядом с метриками токенов.",
    inputSchema: {
      type: "object",
      properties: { project: PROJECT_PROP, rating: { type: "string", enum: ["good", "bad", "1", "2", "3", "4", "5"], description: "good | bad | 1..5" } },
      required: ["rating"],
      additionalProperties: false,
    },
  },
  {
    name: "ab_lab_switch_arm",
    description:
      "Включить выбранное плечо для следующих корневых сессий (arm: \"A\" — стандартная работа без проверяемых плагинов, \"B\" — с проверяемыми плагинами) или принудительно переключить A↔B без arm, не дожидаясь порога токенов/задач. Закрывает текущий блок; текущая сессия плечо не меняет.",
    inputSchema: {
      type: "object",
      properties: {
        project: PROJECT_PROP,
        arm: { type: "string", enum: ["A", "B"], description: "Какое плечо включить: A — стандарт, B — с проверяемыми плагинами; без arm — переключить A↔B" },
      },
      additionalProperties: false,
    },
  },
]

function textResult(value) {
  return { content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] }
}

function errorResult(message) {
  return { content: [{ type: "text", text: message }], isError: true }
}

export function compactStatus(s) {
  if (!s || typeof s !== "object") return s
  const sm = s.summary || {}
  return {
    version: s.version,
    projectDir: s.projectDir,
    enabled: s.enabled,
    paused: s.paused,
    collecting: s.collecting,
    experiment: s.experiment,
    arm: s.arm,
    switches: s.switches,
    lastSwitchAt: s.lastSwitchAt,
    block: s.block,
    actual: s.actual,
    toggle: s.toggle,
    config: s.config,
    readiness: s.readiness || sm.readiness,
    warnings: s.warnings || sm.warnings || [],
    counts: { A: sm.arms && sm.arms.A ? sm.arms.A.tasks : 0, B: sm.arms && sm.arms.B ? sm.arms.B.tasks : 0, excluded: sm.tasksExcluded || null },
    quality: sm.quality || null,
    lastEventAt: s.lastEventAt,
    now: s.now,
    dataDir: s.dataDir,
    reportPath: s.reportPath,
    ...(s.ratedTask ? { ratedTask: s.ratedTask, rating: s.rating } : {}),
    ...(s.switched !== undefined ? { switched: s.switched } : {}),
  }
}

function compactConfig(s) {
  return {
    projectDir: s.projectDir,
    enabled: s.enabled,
    paused: s.paused,
    experiment: s.experiment,
    arm: s.arm,
    block: s.block,
    config: s.config,
    toggle: s.toggle,
    actual: s.actual,
    readiness: s.readiness || (s.summary && s.summary.readiness),
    warnings: s.warnings || (s.summary && s.summary.warnings) || [],
  }
}

/**
 * Creates the MCP JSON-RPC message handler. Injectable for tests:
 *   rpc(method, input, { project }) => Promise<output>
 */
export function createMcpHandler({ rpc, version = readVersion(), env = process.env, cwd = process.cwd() } = {}) {
  if (typeof rpc !== "function") throw new Error("createMcpHandler: rpc function is required")

  function resolveProject(args) {
    const raw = args && args.project !== undefined && args.project !== null && args.project !== "" ? args.project : env.AB_LAB_PROJECT || ""
    if (raw) return path.resolve(cwd, String(raw))
    return cwd
  }

  async function callTool(name, rawArgs) {
    const args = rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs) ? rawArgs : {}
    const project = resolveProject(args)
    const opts = { project }
    try {
      switch (name) {
        case "ab_lab_status": {
          return textResult(compactStatus(await rpc("status", {}, opts)))
        }
        case "ab_lab_report": {
          const r = await rpc("report", {}, opts)
          if (args.markdown === true) return textResult(r && typeof r.markdown === "string" ? r.markdown : "")
          return textResult(r && r.summary ? r.summary : r)
        }
        case "ab_lab_config_get": {
          return textResult(compactConfig(await rpc("status", {}, opts)))
        }
        case "ab_lab_config_set": {
          const patch = {}
          if (Array.isArray(args.testedPlugins)) patch.testedPlugins = args.testedPlugins.filter((x) => typeof x === "string").map((x) => x.trim()).filter(Boolean)
          for (const key of ["blockTokens", "blockTasks", "switchEveryMinutes", "promptPreviewChars"]) {
            if (args[key] !== undefined) patch[key] = args[key]
          }
          if (typeof args.profile === "string") patch.profile = args.profile.trim().slice(0, 64)
          if (args.pricing !== undefined && args.pricing && typeof args.pricing === "object" && !Array.isArray(args.pricing)) {
            patch.pricing = args.pricing
          }
          if (args.startArm !== undefined) patch.startArm = args.startArm
          for (const key of ["manageProjectConfig", "paused", "enabled"]) {
            if (args[key] !== undefined) patch[key] = args[key]
          }
          if (!Object.keys(patch).length) {
            return errorResult("Укажите хотя бы одно поле: testedPlugins, blockTokens, blockTasks, switchEveryMinutes, profile, pricing, startArm, promptPreviewChars, manageProjectConfig, paused, enabled.")
          }
          return textResult(compactStatus(await rpc("saveConfig", patch, opts)))
        }
        case "ab_lab_pause": {
          return textResult(compactStatus(await rpc("pause", { paused: true }, opts)))
        }
        case "ab_lab_resume": {
          return textResult(compactStatus(await rpc("pause", { paused: false }, opts)))
        }
        case "ab_lab_start": {
          return textResult(compactStatus(await rpc("saveConfig", { enabled: true }, opts)))
        }
        case "ab_lab_stop": {
          return textResult(compactStatus(await rpc("stopExperiment", {}, opts)))
        }
        case "ab_lab_switch_arm": {
          const input = {}
          if (args.arm !== undefined && args.arm !== null && args.arm !== "") {
            const arm = String(args.arm).trim().toUpperCase()
            if (arm !== "A" && arm !== "B") return errorResult("Поле arm должно быть A или B.")
            input.arm = arm
          }
          return textResult(compactStatus(await rpc("switchArm", input, opts)))
        }
        case "ab_lab_rate": {
          if (args.rating === undefined || args.rating === null || args.rating === "") return errorResult("Поле rating обязательно: good | bad | 1..5")
          return textResult(compactStatus(await rpc("rate", { rating: String(args.rating) }, opts)))
        }
        default:
          return null
      }
    } catch (e) {
      const msg = (e && e.message) || String(e)
      return errorResult("Ошибка AB Lab: " + msg + (e && e.hint ? "\n" + e.hint : ""))
    }
  }

  async function handleMessage(msg) {
    if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
      return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } }
    }
    const hasId = Object.prototype.hasOwnProperty.call(msg, "id") && msg.id !== undefined
    const method = msg.method
    if (typeof method !== "string") {
      return hasId ? { jsonrpc: "2.0", id: msg.id, error: { code: -32600, message: "Invalid Request" } } : null
    }
    if (method.startsWith("notifications/")) return null
    if (!hasId) return null
    const ok = (result) => ({ jsonrpc: "2.0", id: msg.id, result })
    const fail = (code, message) => ({ jsonrpc: "2.0", id: msg.id, error: { code, message } })
    const params = msg.params && typeof msg.params === "object" && !Array.isArray(msg.params) ? msg.params : {}
    try {
      switch (method) {
        case "initialize": {
          const protocolVersion = typeof params.protocolVersion === "string" && params.protocolVersion ? params.protocolVersion : "2024-11-05"
          return ok({
            protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: MCP_SERVER_NAME, version },
            instructions:
              "Инструменты AB Lab для A/B-замера плагинов оптимизации OpenCode. Передавайте project (абсолютный путь к папке проекта) в каждом вызове, если он не задан через env AB_LAB_PROJECT. Плечо A — стандартная работа без проверяемых плагинов, плечо B — с плагинами из testedPlugins (только плагины OpenCode V2, например opencode-dcp@2.0.6).",
          })
        }
        case "ping":
          return ok({})
        case "tools/list":
          return ok({ tools: MCP_TOOLS })
        case "tools/call": {
          const name = params.name
          if (typeof name !== "string" || !MCP_TOOLS.some((t) => t.name === name)) return fail(-32602, `Unknown tool: ${name}`)
          const result = await callTool(name, params.arguments)
          if (!result) return fail(-32602, `Unknown tool: ${name}`)
          return ok(result)
        }
        default:
          return fail(-32601, `Method not found: ${method}`)
      }
    } catch (e) {
      return fail(-32603, String((e && e.message) || e))
    }
  }

  return { handleMessage, callTool, resolveProject }
}

/** Runs the MCP stdio server: newline-delimited JSON-RPC on stdin/stdout. */
export async function runMcpStdio(opts = {}) {
  const stdin = opts.stdin || process.stdin
  const stdout = opts.stdout || process.stdout
  const env = opts.env || process.env
  const cwd = opts.cwd || process.cwd()
  const version = opts.version || readVersion()
  const rpc = opts.rpc || ((method, input, o) => rpcCall(method, input, { project: o && o.project, env, home: opts.home }))
  const { handleMessage } = createMcpHandler({ rpc, version, env, cwd })
  const send = (obj) => {
    if (obj) stdout.write(JSON.stringify(obj) + "\n")
  }
  const rl = readline.createInterface({ input: stdin, crlfDelay: Infinity })
  let chain = Promise.resolve()
  rl.on("line", (line) => {
    const trimmed = line.trim()
    if (!trimmed) return
    chain = chain.then(async () => {
      let msg
      try {
        msg = JSON.parse(trimmed)
      } catch {
        send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })
        return
      }
      try {
        const response = await handleMessage(msg)
        send(response)
      } catch (e) {
        if (msg && typeof msg === "object" && Object.prototype.hasOwnProperty.call(msg, "id")) {
          send({ jsonrpc: "2.0", id: msg.id, error: { code: -32603, message: String((e && e.message) || e) } })
        }
      }
    })
  })
  await new Promise((resolve) => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      resolve()
    }
    rl.on("close", finish)
    if (typeof stdin.on === "function") {
      stdin.on("end", finish)
      stdin.on("close", finish)
    }
  })
  await chain
}
