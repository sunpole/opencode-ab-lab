// ab-lab CLI: human- and AI-friendly terminal access to the AB Lab RPC (no dependencies).
import os from "node:os"
import path from "node:path"
import { rpcCall } from "./rpc-client.mjs"
import { formatStatus, formatConfig, formatReport } from "./format.mjs"
import { readVersion, mcpEntryPath } from "./meta.mjs"

export class CliError extends Error {}

export const HELP = `ab-lab — CLI для плагина AB Lab (OpenCode V2 / OpenCode Desktop)

Использование:
  ab-lab status [--project <папка>] [--json]
  ab-lab report [--project <папка>] [--json | --md]
  ab-lab config get [--project <папка>] [--json]
  ab-lab config set [--project <папка>] [--plugins <спец>[,<спец>...]]... [--block-tokens <N>]
                    [--block-tasks <N>] [--switch-every-minutes <N>] [--profile <имя>]
                    [--pricing <in,out,cacheRead,cacheWrite>] [--start-arm A|B] [--preview-chars <N>]
                    [--manage-config true|false] [--paused true|false] [--enabled true|false] [--json]
  ab-lab pause|resume|start|stop|switch-arm [--arm A|B] [--project <папка>] [--json]
  ab-lab rate <good|bad|1-5> [--project <папка>] [--json]
  ab-lab mcp-config
  ab-lab mcp
  ab-lab help | version

Команды:
  status        текущее плечо, прогресс блока, фактические плагины, готовность данных
  report        пересобрать отчёт; --json — summary JSON, --md — markdown-отчёт
  config get    показать настройки эксперимента
  config set    изменить настройки (.opencode/ab-lab.jsonc в проекте; смена плагинов начинает новый эксперимент)
  pause/resume  пауза/продолжить измерения (плечо и проектный конфиг не меняются)
  start/stop    запустить сбор / остановить эксперимент (stop возвращает проектный конфиг в плечо A)
  switch-arm    включить плечо A или B (--arm A|B) или переключить A↔B (без --arm) для следующих корневых сессий
  rate          оценить последнюю завершённую задачу (good | bad | 1-5)
  mcp-config    вывести JSON-фрагмент для opencode.jsonc (mcp.servers.ab-lab)
  mcp           запустить MCP-сервер (stdio) для этого плагина

Опции:
  --project <dir>  папка проекта (по умолчанию текущая папка; также env AB_LAB_PROJECT)
  --json           машиночитаемый JSON-вывод
  --md             для report: вывести markdown-отчёт

Сервер OpenCode определяется автоматически: OPENCODE_SERVER_URL (+ OPENCODE_SERVER_PASSWORD) или
~/.config/opencode/service.json (порт 28894 по умолчанию). Проект должен быть открыт в OpenCode
(Desktop или CLI), чтобы его экземпляр AB Lab был активен.`

const VALUE_FLAGS = {
  project: "project",
  plugins: "plugins",
  "block-tokens": "blockTokens",
  "block-tasks": "blockTasks",
  "switch-every-minutes": "switchEveryMinutes",
  profile: "profile",
  pricing: "pricing",
  "start-arm": "startArm",
  "preview-chars": "previewChars",
  "manage-config": "manageProjectConfig",
  paused: "paused",
  enabled: "enabled",
  arm: "arm",
}
const BOOL_FLAGS = new Set(["json", "md", "help", "version"])

/** Parses argv into { positionals, flags }. Supports --flag value and --flag=value. */
export function parseArgv(argv) {
  const flags = {}
  const positionals = []
  const args = Array.isArray(argv) ? argv.map(String) : []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === "--") {
      positionals.push(...args.slice(i + 1))
      break
    }
    if (arg === "-h") {
      flags.help = true
      continue
    }
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=")
      const name = eq >= 0 ? arg.slice(2, eq) : arg.slice(2)
      const inline = eq >= 0 ? arg.slice(eq + 1) : undefined
      if (BOOL_FLAGS.has(name)) {
        if (inline !== undefined) flags[name] = parseBool(inline, `--${name}`)
        else flags[name] = true
        continue
      }
      if (Object.prototype.hasOwnProperty.call(VALUE_FLAGS, name)) {
        let value = inline
        if (value === undefined) {
          value = args[++i]
          if (value === undefined) throw new CliError(`Опция --${name} требует значение`)
        }
        const key = VALUE_FLAGS[name]
        if (key === "plugins") {
          if (!flags.plugins) flags.plugins = []
          flags.plugins.push(value)
        } else {
          flags[key] = value
        }
        continue
      }
      throw new CliError(`Неизвестная опция: --${name}. Запустите ab-lab help.`)
    }
    if (arg.startsWith("-") && arg !== "-") throw new CliError(`Неизвестная опция: ${arg}. Запустите ab-lab help.`)
    positionals.push(arg)
  }
  return { positionals, flags }
}

function parseBool(value, name) {
  const s = String(value).trim().toLowerCase()
  if (["true", "1", "yes", "on", "да"].includes(s)) return true
  if (["false", "0", "no", "off", "нет"].includes(s)) return false
  throw new CliError(`${name}: ожидается true или false, получено «${value}»`)
}

function parseIntStrict(value, name, min, max) {
  const s = String(value).trim().replace(/[\s\u00A0_]/g, "")
  if (!/^-?\d+$/.test(s)) throw new CliError(`${name}: ожидается целое число, получено «${value}»`)
  const n = Number(s)
  if (!Number.isSafeInteger(n)) throw new CliError(`${name}: слишком большое число`)
  if (min !== undefined && n < min) throw new CliError(`${name}: минимум ${min}, получено ${n}`)
  if (max !== undefined && n > max) throw new CliError(`${name}: максимум ${max}, получено ${n}`)
  return n
}

/** Builds the saveConfig patch from CLI flags (validates values before sending). */
export function buildConfigPatch(flags) {
  const patch = {}
  if (flags.plugins !== undefined) {
    const list = (Array.isArray(flags.plugins) ? flags.plugins : [flags.plugins])
      .flatMap((s) => String(s).split(/[\n,]+/))
      .map((s) => s.trim())
      .filter(Boolean)
    patch.testedPlugins = [...new Set(list)]
  }
  if (flags.blockTokens !== undefined) patch.blockTokens = parseIntStrict(flags.blockTokens, "--block-tokens", 1000, 1000000000)
  if (flags.blockTasks !== undefined) patch.blockTasks = parseIntStrict(flags.blockTasks, "--block-tasks", 0, 1000)
  if (flags.switchEveryMinutes !== undefined) patch.switchEveryMinutes = parseIntStrict(flags.switchEveryMinutes, "--switch-every-minutes", 0, 10080)
  if (flags.profile !== undefined) patch.profile = String(flags.profile).trim().slice(0, 64)
  if (flags.pricing !== undefined) {
    const raw = String(flags.pricing).trim()
    const bySemi = raw.split(/[;\s]+/).map((s) => s.trim()).filter(Boolean)
    const byComma = raw.split(",").map((s) => s.trim())
    const parts = bySemi.length === 4 ? bySemi : byComma.length === 4 ? byComma : bySemi
    if (parts.length !== 4) throw new CliError("--pricing: ожидается 4 числа: input, output, cacheRead, cacheWrite ($ за 1M токенов, дроби через точку)")
    const nums = parts.map((s) => Number(String(s).replace(",", ".")))
    if (nums.some((n) => !Number.isFinite(n) || n < 0)) throw new CliError("--pricing: все 4 значения должны быть неотрицательными числами")
    patch.pricing = { input: nums[0], output: nums[1], cacheRead: nums[2], cacheWrite: nums[3] }
  }
  if (flags.previewChars !== undefined) patch.promptPreviewChars = parseIntStrict(flags.previewChars, "--preview-chars", 0, 300)
  if (flags.startArm !== undefined) {
    const arm = String(flags.startArm).trim().toUpperCase()
    if (arm !== "A" && arm !== "B") throw new CliError("--start-arm: ожидается A или B")
    patch.startArm = arm
  }
  if (flags.manageProjectConfig !== undefined) patch.manageProjectConfig = parseBool(flags.manageProjectConfig, "--manage-config")
  if (flags.paused !== undefined) patch.paused = parseBool(flags.paused, "--paused")
  if (flags.enabled !== undefined) patch.enabled = parseBool(flags.enabled, "--enabled")
  return patch
}

export function mcpConfigSnippet(entry = mcpEntryPath()) {
  return {
    mcp: {
      servers: {
        "ab-lab": {
          type: "local",
          command: ["node", String(entry).replace(/\\/g, "/")],
        },
      },
    },
  }
}

function compactConfig(status) {
  return {
    projectDir: status.projectDir,
    enabled: status.enabled,
    paused: status.paused,
    experiment: status.experiment,
    arm: status.arm,
    block: status.block,
    config: status.config,
    toggle: status.toggle,
  }
}

/**
 * Runs the CLI. Returns an exit code. Injectable for tests:
 * ctx = { stdout, stderr, rpc, env, home, cwd }
 */
export async function runCli(argv, ctx = {}) {
  const out = ctx.stdout || process.stdout
  const err = ctx.stderr || process.stderr
  const env = ctx.env || process.env
  const home = ctx.home || os.homedir()
  const cwd = ctx.cwd || process.cwd()
  const rpc = ctx.rpc || ((method, input, opts) => rpcCall(method, input, { ...(opts || {}), env, home }))
  const write = (s) => out.write(s)
  const writeErr = (s) => err.write(s)
  const writeJson = (value) => write(JSON.stringify(value, null, 2) + "\n")

  try {
    const { positionals, flags } = parseArgv(argv)
    const cmd = positionals[0]
    if (flags.version || cmd === "version") {
      write(readVersion() + "\n")
      return 0
    }
    if (flags.help || !cmd || cmd === "help") {
      write(HELP + "\n")
      return 0
    }
    if (cmd === "mcp-config") {
      writeJson(mcpConfigSnippet(ctx.mcpEntry || mcpEntryPath()))
      return 0
    }
    if (cmd === "mcp") {
      const { runMcpStdio } = await import("./mcp.mjs")
      await runMcpStdio({ env, home, cwd, version: readVersion() })
      return 0
    }

    const project = flags.project ? path.resolve(cwd, String(flags.project)) : env.AB_LAB_PROJECT ? path.resolve(cwd, env.AB_LAB_PROJECT) : cwd
    const json = !!flags.json
    const opts = { project }

    const outputStatus = (payload, message) => {
      if (json) {
        writeJson(payload)
      } else {
        if (message) write(message + "\n")
        write(formatStatus(payload) + "\n")
      }
    }

    switch (cmd) {
      case "status": {
        const s = await rpc("status", {}, opts)
        if (json) writeJson(s)
        else write(formatStatus(s) + "\n")
        return 0
      }
      case "report": {
        const r = await rpc("report", {}, opts)
        if (flags.md) write((r && r.markdown ? r.markdown : "") + (r && r.markdown && r.markdown.endsWith("\n") ? "" : "\n"))
        else if (json) writeJson(r && r.summary ? r.summary : r)
        else write(formatReport(r && r.summary ? r.summary : r) + "\n")
        return 0
      }
      case "config": {
        const sub = positionals[1] || "get"
        if (sub === "get") {
          const s = await rpc("status", {}, opts)
          if (json) writeJson(compactConfig(s))
          else write(formatConfig(s) + "\n")
          return 0
        }
        if (sub === "set") {
          const patch = buildConfigPatch(flags)
          if (!Object.keys(patch).length) {
            throw new CliError("config set: укажите хотя бы одну опцию (--plugins, --block-tokens, --block-tasks, --start-arm, --preview-chars, --manage-config, --paused, --enabled)")
          }
          const s = await rpc("saveConfig", patch, opts)
          outputStatus(s, "Настройки сохранены.")
          return 0
        }
        throw new CliError(`Неизвестная подкоманда config: ${sub} (ожидается get или set)`)
      }
      case "pause": {
        const s = await rpc("pause", { paused: true }, opts)
        outputStatus(s, "Измерения приостановлены.")
        return 0
      }
      case "resume": {
        const s = await rpc("pause", { paused: false }, opts)
        outputStatus(s, "Измерения возобновлены.")
        return 0
      }
      case "start": {
        const s = await rpc("saveConfig", { enabled: true }, opts)
        outputStatus(s, "Сбор запущен.")
        return 0
      }
      case "stop": {
        const s = await rpc("stopExperiment", {}, opts)
        outputStatus(s, "Эксперимент остановлен; управляемый проектный конфиг возвращён в стандартное состояние (плечо A, без проверяемых плагинов).")
        return 0
      }
      case "switch-arm": {
        let input = {}
        let message = "Плечо переключено для следующих корневых сессий."
        if (flags.arm !== undefined) {
          const arm = String(flags.arm).trim().toUpperCase()
          if (arm !== "A" && arm !== "B") throw new CliError("--arm: ожидается A или B")
          input = { arm }
          message = arm === "A" ? "Плечо A включено для следующих корневых сессий." : "Плечо B включено для следующих корневых сессий."
        }
        const s = await rpc("switchArm", input, opts)
        if (input.arm && s && s.switched === false) message = `Плечо ${input.arm} уже включено.`
        outputStatus(s, message)
        return 0
      }
      case "rate": {
        const rating = positionals[1]
        if (!rating) throw new CliError("rate: укажите оценку: good, bad или число 1–5")
        const s = await rpc("rate", { rating: String(rating) }, opts)
        outputStatus(s, `Оценка сохранена: ${(s && s.ratedTask) || "задача"} = ${(s && s.rating) || rating}.`)
        return 0
      }
      default:
        throw new CliError(`Неизвестная команда: ${cmd}. Запустите ab-lab help.`)
    }
  } catch (e) {
    writeErr(`Ошибка: ${(e && e.message) || e}\n`)
    if (e && e.hint) writeErr(`${e.hint}\n`)
    return 1
  }
}
