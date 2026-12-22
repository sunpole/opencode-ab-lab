// ab-lab RPC client: calls the local OpenCode server RPC endpoint (rpcId "u-ab-lab").
// Only talks to the local OpenCode server (localhost HTTP); no third-party dependencies.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

export const RPC_ID = "u-ab-lab"
export const DEFAULT_PORT = 28894
export const DEFAULT_HOST = "127.0.0.1"

export class RpcClientError extends Error {
  constructor(message, { type = "", status = 0, hint = "" } = {}) {
    super(message)
    this.name = "RpcClientError"
    this.type = type
    this.status = status
    this.hint = hint
  }
}

/** OpenCode config directory (XDG-aware; OPENCODE_CONFIG_DIR wins). */
export function configDir(env = process.env, home = os.homedir()) {
  if (env.OPENCODE_CONFIG_DIR) return env.OPENCODE_CONFIG_DIR
  const base = env.XDG_CONFIG_HOME || path.join(home, ".config")
  return path.join(base, "opencode")
}

/**
 * Server URL and password discovery:
 *   1. env OPENCODE_SERVER_URL (+ optional OPENCODE_SERVER_PASSWORD);
 *   2. <config>/service.json (password, optional port/host; default 127.0.0.1:28894).
 */
export function discoverServer(env = process.env, home = os.homedir()) {
  if (env.OPENCODE_SERVER_URL) {
    return { url: String(env.OPENCODE_SERVER_URL).replace(/\/+$/, ""), password: env.OPENCODE_SERVER_PASSWORD || "", source: "env" }
  }
  const file = path.join(configDir(env, home), "service.json")
  let raw
  try {
    raw = fs.readFileSync(file, "utf8")
  } catch {
    throw new RpcClientError(`Не найден файл сервиса OpenCode: ${file}`, {
      hint: "Запустите OpenCode (сервис) или задайте OPENCODE_SERVER_URL и OPENCODE_SERVER_PASSWORD.",
    })
  }
  let svc
  try {
    svc = JSON.parse(raw)
  } catch {
    throw new RpcClientError(`Не удалось прочитать ${file}`, { hint: "Проверьте, что файл сервиса OpenCode не повреждён." })
  }
  const port = Number(svc && svc.port) || DEFAULT_PORT
  const host = svc && typeof svc.host === "string" && svc.host ? svc.host : DEFAULT_HOST
  return { url: `http://${host}:${port}`, password: svc && typeof svc.password === "string" ? svc.password : "", source: file }
}

/**
 * RPC endpoint URL. The location query uses the bracket form the OpenCode client uses:
 *   ?location[directory]=<url-encoded absolute project path>
 */
export function buildRpcUrl(serverUrl, method, project) {
  const base = String(serverUrl).replace(/\/+$/, "")
  let url = `${base}/api/rpc/${encodeURIComponent(RPC_ID)}/${encodeURIComponent(method)}`
  if (project) url += `?location[directory]=${encodeURIComponent(path.resolve(String(project)))}`
  return url
}

function hintFor(type, status, project) {
  const where = project ? ` для проекта ${path.resolve(String(project))}` : ""
  if (type === "rpc.method_not_found" || type === "rpc.unavailable" || status === 404) {
    return `RPC AB Lab не найден${where}. Убедитесь, что проект открыт в OpenCode (Desktop или CLI) и плагин opencode-ab-lab включён в opencode.jsonc.`
  }
  if (type === "rpc.invalid_input") return "Проверьте аргументы: типы и диапазоны значений не прошли проверку схемы RPC."
  if (status === 401 || status === 403) return "Сервер отклонил пароль. Проверьте service.json или OPENCODE_SERVER_PASSWORD."
  return ""
}

/** Calls a plugin RPC method on the local OpenCode server and returns the unwrapped output. */
export async function rpcCall(method, input = {}, opts = {}) {
  const { project, env = process.env, home = os.homedir(), fetchImpl = globalThis.fetch, timeoutMs = 20000, server } = opts
  if (typeof fetchImpl !== "function") throw new RpcClientError("fetch недоступен (нужен Node.js 20+).")
  const srv = server || discoverServer(env, home)
  const url = buildRpcUrl(srv.url, method, project)
  const headers = { "Content-Type": "application/json" }
  if (srv.password) headers.Authorization = "Basic " + Buffer.from(`opencode:${srv.password}`, "utf8").toString("base64")
  const signal = typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(timeoutMs) : undefined
  let res
  try {
    res = await fetchImpl(url, { method: "POST", headers, body: JSON.stringify({ input: input || {} }), signal })
  } catch (e) {
    const cause = e && e.cause && e.cause.message ? e.cause.message : (e && e.message) || String(e)
    throw new RpcClientError(`Не удалось подключиться к серверу OpenCode (${srv.url}): ${cause}`, {
      hint: "Проверьте, что OpenCode запущен: opencode service status.",
    })
  }
  let text = ""
  try {
    text = await res.text()
  } catch {
    /* ignore */
  }
  let json = null
  if (text) {
    try {
      json = JSON.parse(text)
    } catch {
      json = null
    }
  }
  if (!res.ok || (json && json._tag === "RpcError")) {
    const type = (json && json.type) || ""
    const message = (json && json.message) || res.statusText || `HTTP ${res.status}`
    throw new RpcClientError(message, { type, status: res.status, hint: hintFor(type, res.status, project) })
  }
  if (json && typeof json === "object" && Object.prototype.hasOwnProperty.call(json, "output")) return json.output
  return json || {}
}
