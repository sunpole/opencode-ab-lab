import test from "node:test"
import assert from "node:assert/strict"
import http from "node:http"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { spawn } from "node:child_process"
import { rpcCall, buildRpcUrl, discoverServer, configDir, RpcClientError, RPC_ID, DEFAULT_PORT } from "../bin/lib/rpc-client.mjs"
import { parseArgv, buildConfigPatch, runCli, mcpConfigSnippet, CliError, HELP } from "../bin/lib/cli.mjs"
import { formatStatus, formatReport, formatConfig } from "../bin/lib/format.mjs"
import { createMcpHandler, MCP_TOOLS, MCP_SERVER_NAME } from "../bin/lib/mcp.mjs"
import { readVersion, mcpEntryPath } from "../bin/lib/meta.mjs"
import { VERSION } from "../src/core.mjs"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, "..")
const MODEL = "opencode-go/deepseek-v4.1-flash"
const EXP = "exp-abc12345"

function armSummary(arm) {
  return {
    arm,
    tasks: 3,
    sessions: 3,
    totalTokens: 150000,
    freshTokens: 120000,
    medianTokensPerTask: 48000,
    avgTokensPerTask: 50000,
    avgFreshPerTask: 40000,
    medianFreshPerTask: 38000,
    avgInput: 30000,
    avgCacheRead: 10000,
    avgCacheWrite: 500,
    avgOutput: 2500,
    avgReasoning: 500,
    cacheHitPct: 25,
    avgSteps: 10,
    avgSubSteps: 1,
    avgSubTokens: 2000,
    avgToolCalls: 12,
    avgToolOutputChars: 9000,
    avgToolErrors: 0.3,
    avgCompactions: 0,
    avgErrorSteps: 0.3,
    avgLatencyMs: 90000,
    medianLatencyMs: 80000,
    avgStepLatencyMs: 9000,
    auxTokens: 100,
    totalCost: 0.05,
    avgCost: 0.016,
    rated: 1,
    good: arm === "A" ? 1 : 0,
    bad: arm === "B" ? 1 : 0,
    avgQuality: 4,
    models: [MODEL],
  }
}

function makeSummary() {
  return {
    tool: "opencode-ab-lab",
    version: VERSION,
    dataVersion: 2,
    rpcVersion: 1,
    generatedAt: 1797900000000,
    projectDir: "E:/demo/project",
    experimentId: EXP,
    arms: { A: armSummary("A"), B: armSummary("B") },
    delta: { avgTokensPerTask: "-37,5%", avgFreshPerTask: "-33,3%", avgCacheRead: "+10,0%", avgLatencyMs: "-12,0%" },
    readiness: { level: "first", label: "первые наблюдения (3–9 задач на плечо)", note: "Ориентиры по числу задач, а не статистическая значимость." },
    models: [
      { model: MODEL, tasksA: 3, tasksB: 3, avgTokensPerTaskA: 50000, avgTokensPerTaskB: 30000, deltaTokensPerTask: "-40,0%" },
      { model: "other/model", tasksA: 1, tasksB: 1, avgTokensPerTaskA: 2000, avgTokensPerTaskB: 2100, deltaTokensPerTask: "+5,0%" },
    ],
    quality: { note: "Оценено задач: A=1, B=1.", A: { rated: 1, good: 1, bad: 0, avgScore: 4 }, B: { rated: 1, good: 0, bad: 1, avgScore: 0 } },
    warnings: ["В замерах участвовали разные модели: ..."],
    tasksExcluded: { mismatch: 1, unknown: 0, parallel: 1, otherExperiment: 0 },
    tasksTotalInExperiment: 8,
    tasksIncluded: 6,
    verdict: "данных достаточно для предварительного вывода; окончательный вывод — после ИИ-анализа",
  }
}

function makeStatus(overrides = {}) {
  const summary = makeSummary()
  return {
    ok: true,
    version: VERSION,
    rpcVersion: 1,
    dataVersion: 2,
    projectDir: "E:/demo/project",
    dataDir: "E:/data/opencode-ab-lab/projects/demo",
    reportPath: "E:/data/opencode-ab-lab/projects/demo/report.md",
    summaryPath: "E:/data/opencode-ab-lab/projects/demo/report.json",
    enabled: true,
    paused: false,
    stopped: false,
    collecting: true,
    config: { enabled: true, testedPlugins: ["opencode-dcp@2.0.6"], blockTokens: 150000, blockTasks: 5, startArm: "A", manageProjectConfig: true, promptPreviewChars: 0, paused: false },
    experiment: { id: EXP, startedAt: 1797900000000, observeOnly: false, testedPlugins: ["opencode-dcp@2.0.6"] },
    arm: "A",
    switches: 1,
    lastSwitchAt: 1797900100000,
    block: { index: 1, tokens: 45000, blockTokens: 150000, tasks: 2, blockTasks: 5, tokensPct: 30, tasksPct: 40 },
    toggle: { status: "unchanged", arm: "A" },
    configError: null,
    lastEventAt: 1797900200000,
    now: 1797900300000,
    actual: { arm: "A", known: true, expectedTested: [], activeTested: [], matched: true, missing: [], unexpected: [] },
    readiness: summary.readiness,
    warnings: summary.warnings,
    summary,
    ...overrides,
  }
}

function makeReportPayload() {
  const summary = makeSummary()
  return {
    ok: true,
    version: VERSION,
    generatedAt: 1797900000000,
    markdown: "# AB Lab — отчёт A/B замера\n\n## 1. Предупреждения\n\n- ок\n\n```text\nprompt\n```\n",
    aiPrompt: "prompt",
    summary,
    reportPath: "E:/data/report.md",
    summaryPath: "E:/data/report.json",
    dataDir: "E:/data",
  }
}

function capturingIo() {
  let out = ""
  let err = ""
  return {
    stdout: { write: (s) => (out += String(s)) },
    stderr: { write: (s) => (err += String(s)) },
    get out() {
      return out
    },
    get err() {
      return err
    },
  }
}

function fakeRpc(responder) {
  const calls = []
  const fn = async (method, input, opts) => {
    calls.push({ method, input, opts })
    if (responder) return responder(method, input, opts)
    if (method === "status") return makeStatus({ projectDir: opts.project })
    if (method === "report") return makeReportPayload()
    if (method === "pause") return makeStatus({ paused: !!input.paused, collecting: !input.paused })
    if (method === "rate") return { ...makeStatus(), ratedTask: "s1:t1", rating: input.rating }
    if (method === "saveConfig") return makeStatus({ config: { ...makeStatus().config, ...input }, enabled: input.enabled !== undefined ? input.enabled : true })
    if (method === "stopExperiment") return makeStatus({ enabled: false, stopped: true, collecting: false })
    if (method === "switchArm") return makeStatus({ arm: "B" })
    return makeStatus()
  }
  fn.calls = calls
  return fn
}

async function withMockServer(handler, fn) {
  const server = http.createServer(handler)
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  const port = server.address().port
  try {
    return await fn(`http://127.0.0.1:${port}`)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

// ------------------------------------------------------------------ rpc-client

test("rpc-client: buildRpcUrl — путь метода и location[directory]", () => {
  const url = buildRpcUrl("http://127.0.0.1:28894/", "status", "E:/demo/project 1")
  assert.ok(url.startsWith("http://127.0.0.1:28894/api/rpc/u-ab-lab/status?location[directory]="))
  assert.ok(url.includes(encodeURIComponent(path.resolve("E:/demo/project 1"))))
  assert.equal(buildRpcUrl("http://127.0.0.1:28894", "report", ""), "http://127.0.0.1:28894/api/rpc/u-ab-lab/report")
})

test("rpc-client: discoverServer — env, service.json, порт по умолчанию, отсутствие файла", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ab-lab-cli-"))
  try {
    assert.equal(configDir({ XDG_CONFIG_HOME: path.join(tmp, "xdg") }, tmp), path.join(tmp, "xdg", "opencode"))
    assert.equal(configDir({ OPENCODE_CONFIG_DIR: path.join(tmp, "custom") }, tmp), path.join(tmp, "custom"))

    const fromEnv = discoverServer({ OPENCODE_SERVER_URL: "http://127.0.0.1:9999/", OPENCODE_SERVER_PASSWORD: "pw" }, tmp)
    assert.equal(fromEnv.url, "http://127.0.0.1:9999")
    assert.equal(fromEnv.password, "pw")

    const dir = path.join(tmp, "xdg", "opencode")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, "service.json"), JSON.stringify({ password: "secret" }))
    const def = discoverServer({ XDG_CONFIG_HOME: path.join(tmp, "xdg") }, tmp)
    assert.equal(def.url, `http://127.0.0.1:${DEFAULT_PORT}`)
    assert.equal(def.password, "secret")

    fs.writeFileSync(path.join(dir, "service.json"), JSON.stringify({ password: "s2", port: 28999, host: "127.0.0.1" }))
    const custom = discoverServer({ XDG_CONFIG_HOME: path.join(tmp, "xdg") }, tmp)
    assert.equal(custom.url, "http://127.0.0.1:28999")

    assert.throws(() => discoverServer({ XDG_CONFIG_HOME: path.join(tmp, "nope") }, tmp), (e) => e instanceof RpcClientError && e.hint.includes("OPENCODE_SERVER_URL"))
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test("rpc-client: rpcCall — Basic auth, тело {input}, location, разворачивает output; ошибки с подсказками", async () => {
  const seen = []
  let mode = "ok"
  await withMockServer(
    (req, res) => {
      let body = ""
      req.on("data", (c) => (body += c))
      req.on("end", () => {
        seen.push({ url: req.url, method: req.method, auth: req.headers.authorization, body: JSON.parse(body || "{}") })
        res.setHeader("Content-Type", "application/json")
        if (mode === "ok") {
          res.end(JSON.stringify({ output: makeStatus({ projectDir: "E:/proj" }) }))
        } else if (mode === "invalid") {
          res.statusCode = 400
          res.end(JSON.stringify({ _tag: "RpcError", type: "rpc.invalid_input", message: "Expected number at [\"blockTokens\"]" }))
        } else {
          res.statusCode = 404
          res.end("not found")
        }
      })
    },
    async (url) => {
      const env = { OPENCODE_SERVER_URL: url, OPENCODE_SERVER_PASSWORD: "secret" }
      const out = await rpcCall("status", {}, { project: "E:/proj", env })
      assert.equal(out.version, VERSION)
      assert.equal(out.projectDir, "E:/proj")
      const call = seen.pop()
      assert.equal(call.url, "/api/rpc/u-ab-lab/status?location[directory]=" + encodeURIComponent(path.resolve("E:/proj")))
      assert.equal(call.method, "POST")
      assert.equal(call.auth, "Basic " + Buffer.from("opencode:secret").toString("base64"))
      assert.deepEqual(call.body, { input: {} })

      mode = "invalid"
      await assert.rejects(
        () => rpcCall("saveConfig", { blockTokens: "abc" }, { project: "E:/proj", env }),
        (e) => e instanceof RpcClientError && e.type === "rpc.invalid_input" && e.status === 400 && e.message.includes("Expected number") && e.hint.includes("аргументы"),
      )
      mode = "404"
      await assert.rejects(
        () => rpcCall("status", {}, { project: "E:/missing", env }),
        (e) => e instanceof RpcClientError && e.status === 404 && e.hint.includes("проект открыт в OpenCode"),
      )
      await assert.rejects(
        () => rpcCall("status", {}, { env: { OPENCODE_SERVER_URL: "http://127.0.0.1:1", OPENCODE_SERVER_PASSWORD: "" }, timeoutMs: 1500 }),
        (e) => e instanceof RpcClientError && e.hint.includes("opencode service status"),
      )
    },
  )
})

// ------------------------------------------------------------------ CLI parsing

test("CLI parseArgv: позиционные, значения, --flag=value, повторяемые --plugins, ошибки", () => {
  const p = parseArgv(["config", "set", "--plugins", "a@1,b@2", "--block-tokens=200000", "--block-tasks", "1", "--start-arm", "B", "--paused", "true", "--json"])
  assert.deepEqual(p.positionals, ["config", "set"])
  assert.deepEqual(p.flags.plugins, ["a@1,b@2"])
  assert.equal(p.flags.blockTokens, "200000")
  assert.equal(p.flags.blockTasks, "1")
  assert.equal(p.flags.startArm, "B")
  assert.equal(p.flags.paused, "true")
  assert.equal(p.flags.json, true)
  const multi = parseArgv(["config", "set", "--plugins", "a@1", "--plugins", "b@2"])
  assert.deepEqual(multi.flags.plugins, ["a@1", "b@2"])
  const proj = parseArgv(["status", "--project", "C:/work/proj"])
  assert.equal(proj.flags.project, "C:/work/proj")
  assert.throws(() => parseArgv(["status", "--bogus"]), CliError)
  assert.throws(() => parseArgv(["status", "--project"]), CliError)
  assert.throws(() => parseArgv(["-x"]), CliError)
})

test("CLI buildConfigPatch: плагины, числа, enum, boolean, ошибки валидации", () => {
  const patch = buildConfigPatch({ plugins: ["a@1, b@2", "a@1"], blockTokens: "150000", blockTasks: "0", startArm: "b", paused: "true", enabled: "0", manageProjectConfig: "false", previewChars: "60" })
  assert.deepEqual(patch, { testedPlugins: ["a@1", "b@2"], blockTokens: 150000, blockTasks: 0, startArm: "B", paused: true, enabled: false, manageProjectConfig: false, promptPreviewChars: 60 })
  assert.deepEqual(buildConfigPatch({ plugins: [""] }), { testedPlugins: [] })
  assert.deepEqual(buildConfigPatch({}), {})
  assert.throws(() => buildConfigPatch({ blockTokens: "999" }), CliError)
  assert.throws(() => buildConfigPatch({ blockTokens: "abc" }), CliError)
  assert.throws(() => buildConfigPatch({ blockTasks: "-1" }), CliError)
  assert.throws(() => buildConfigPatch({ previewChars: "301" }), CliError)
  assert.throws(() => buildConfigPatch({ startArm: "C" }), CliError)
  assert.throws(() => buildConfigPatch({ paused: "maybe" }), CliError)
})

// ------------------------------------------------------------------ CLI run

test("CLI runCli: status/--json, report/--md/--json, project resolution", async () => {
  const io = capturingIo()
  const rpc = fakeRpc()
  const env = { AB_LAB_PROJECT: "E:/from-env" }
  let code = await runCli(["status"], { ...io, rpc, env, cwd: "E:/cwd" })
  assert.equal(code, 0)
  assert.equal(rpc.calls[0].opts.project, path.resolve("E:/from-env"))
  assert.ok(io.out.includes(`AB Lab v${VERSION}`))
  assert.ok(io.out.includes("первые наблюдения"))

  const io2 = capturingIo()
  const rpc2 = fakeRpc()
  code = await runCli(["status", "--json", "--project", "sub"], { ...io2, rpc: rpc2, env: {}, cwd: "E:/cwd" })
  assert.equal(code, 0)
  assert.equal(rpc2.calls[0].opts.project, path.resolve("E:/cwd", "sub"))
  const parsed = JSON.parse(io2.out)
  assert.equal(parsed.version, VERSION)
  assert.equal(parsed.arm, "A")

  const io3 = capturingIo()
  const rpc3 = fakeRpc()
  code = await runCli(["report", "--md"], { ...io3, rpc: rpc3, env: {}, cwd: "E:/cwd" })
  assert.equal(code, 0)
  assert.ok(io3.out.startsWith("# AB Lab — отчёт"))
  code = await runCli(["report", "--json"], { ...io3, rpc: rpc3, env: {}, cwd: "E:/cwd" })
  assert.equal(code, 0)
  const io4 = capturingIo()
  code = await runCli(["report"], { ...io4, rpc: rpc3, env: {}, cwd: "E:/cwd" })
  assert.equal(code, 0)
  assert.ok(io4.out.includes("Готовность данных: первые наблюдения"))
  assert.ok(io4.out.includes("B−A"))
  const reportJson = JSON.parse(io3.out.slice(io3.out.indexOf("{\n")))
  assert.equal(reportJson.readiness.level, "first")
})

test("CLI runCli: config get/set, pause/resume/start/stop/switch-arm/rate", async () => {
  const io = capturingIo()
  const rpc = fakeRpc()
  const ctx = { ...io, rpc, env: {}, cwd: "E:/cwd" }
  assert.equal(await runCli(["config", "get"], ctx), 0)
  assert.ok(io.out.includes("blockTokens: 150000"))
  assert.ok(io.out.includes("opencode-dcp@2.0.6"))

  const ioSet = capturingIo()
  const rpcSet = fakeRpc()
  let code = await runCli(["config", "set", "--plugins", "opencode-dcp@2.0.6", "--block-tasks", "1", "--start-arm", "B"], { ...ioSet, rpc: rpcSet, env: {}, cwd: "E:/cwd" })
  assert.equal(code, 0)
  assert.deepEqual(rpcSet.calls[0], { method: "saveConfig", input: { testedPlugins: ["opencode-dcp@2.0.6"], blockTasks: 1, startArm: "B" }, opts: { project: "E:/cwd" } })
  assert.ok(ioSet.out.includes("Настройки сохранены."))

  const ioErr = capturingIo()
  code = await runCli(["config", "set"], { ...ioErr, rpc: fakeRpc(), env: {}, cwd: "E:/cwd" })
  assert.equal(code, 1)
  assert.ok(ioErr.err.includes("хотя бы одну опцию"))

  const seq = [
    [["pause"], "pause", { paused: true }],
    [["resume"], "pause", { paused: false }],
    [["start"], "saveConfig", { enabled: true }],
    [["stop"], "stopExperiment", {}],
    [["switch-arm"], "switchArm", {}],
    [["switch-arm", "--arm", "A"], "switchArm", { arm: "A" }],
    [["switch-arm", "--arm=b"], "switchArm", { arm: "B" }],
    [["rate", "good"], "rate", { rating: "good" }],
  ]
  for (const [argv, method, input] of seq) {
    const ioX = capturingIo()
    const rpcX = fakeRpc()
    const c = await runCli(argv, { ...ioX, rpc: rpcX, env: {}, cwd: "E:/cwd" })
    assert.equal(c, 0, argv.join(" "))
    assert.equal(rpcX.calls[0].method, method)
    assert.deepEqual(rpcX.calls[0].input, input)
  }
  const ioNoRating = capturingIo()
  code = await runCli(["rate"], { ...ioNoRating, rpc: fakeRpc(), env: {}, cwd: "E:/cwd" })
  assert.equal(code, 1)
  assert.ok(ioNoRating.err.includes("good, bad"))

  const ioBadArm = capturingIo()
  code = await runCli(["switch-arm", "--arm", "C"], { ...ioBadArm, rpc: fakeRpc(), env: {}, cwd: "E:/cwd" })
  assert.equal(code, 1)
  assert.ok(ioBadArm.err.includes("--arm: ожидается A или B"))
})

test("CLI runCli: mcp-config, help, version, неизвестная команда и ошибка RPC", async () => {
  const io = capturingIo()
  assert.equal(await runCli(["mcp-config"], io), 0)
  const cfg = JSON.parse(io.out)
  assert.equal(cfg.mcp.servers["ab-lab"].type, "local")
  assert.equal(cfg.mcp.servers["ab-lab"].command[0], "node")
  assert.ok(cfg.mcp.servers["ab-lab"].command[1].replace(/\\/g, "/").endsWith("/bin/ab-lab-mcp.mjs"))
  assert.equal(cfg.mcp.servers["ab-lab"].command[1], mcpEntryPath().replace(/\\/g, "/"))

  const ioHelp = capturingIo()
  assert.equal(await runCli(["help"], ioHelp), 0)
  assert.ok(ioHelp.out.includes("ab-lab status"))
  assert.ok(HELP.includes("mcp-config"))

  const ioVer = capturingIo()
  assert.equal(await runCli(["--version"], ioVer), 0)
  assert.equal(ioVer.out.trim(), readVersion())

  const ioBad = capturingIo()
  assert.equal(await runCli(["frobnicate"], { ...ioBad, rpc: fakeRpc(), env: {}, cwd: "E:/cwd" }), 1)
  assert.ok(ioBad.err.includes("Неизвестная команда"))

  const ioFail = capturingIo()
  const failing = async () => {
    const e = new Error("RPC AB Lab не найден")
    e.hint = "Откройте проект в OpenCode."
    throw e
  }
  assert.equal(await runCli(["status"], { ...ioFail, rpc: failing, env: {}, cwd: "E:/cwd" }), 1)
  assert.ok(ioFail.err.includes("RPC AB Lab не найден"))
  assert.ok(ioFail.err.includes("Откройте проект"))
})

// ------------------------------------------------------------------ formatting

test("formatStatus/formatConfig/formatReport: человекочитаемый вывод", () => {
  const s = makeStatus({ toggle: { status: "foreign", file: "E:/p/.opencode/opencode.jsonc" } })
  const st = formatStatus(s)
  assert.ok(st.includes(`AB Lab v${VERSION}`))
  assert.ok(st.includes("Следующее плечо: A — стандартная работа"))
  assert.ok(st.includes("45 000 / 150 000 токенов"))
  assert.ok(st.includes("2 / 5 задач"))
  assert.ok(st.includes("совпадают с плечом"))
  assert.ok(st.includes("Готовность: первые наблюдения"))
  assert.ok(st.includes("чужой .opencode/opencode.jsonc"))
  assert.ok(st.includes("Предупреждений: 1"))
  assert.ok(st.includes("Отчёт: E:/data"))

  const stMismatch = formatStatus(makeStatus({ arm: "B", actual: { arm: "B", known: true, matched: false, missing: ["opencode-dcp"], unexpected: [], expectedTested: ["opencode-dcp"], activeTested: [] } }))
  assert.ok(stMismatch.includes("НЕ совпадают с плечом"))
  assert.ok(stMismatch.includes("Не загружены: opencode-dcp"))

  const cfg = formatConfig(s)
  assert.ok(cfg.includes("Проверяемые плагины (B): opencode-dcp@2.0.6"))
  assert.ok(cfg.includes("blockTasks: 5"))

  const rep = formatReport(makeSummary())
  assert.ok(rep.includes("Готовность данных: первые наблюдения"))
  assert.ok(rep.includes("-37,5%"))
  assert.ok(rep.includes("opencode-go/deepseek-v4.1-flash"))
  assert.ok(rep.includes("Исключено из сравнения: 2"))
  assert.ok(rep.includes("Оценено задач: A=1, B=1."))
  assert.ok(rep.includes("разные модели"))
})

// ------------------------------------------------------------------ MCP

test("MCP: initialize, ping, notifications, tools/list, неизвестный метод", async () => {
  const { handleMessage } = createMcpHandler({ rpc: fakeRpc(), version: VERSION, env: {}, cwd: "E:/cwd" })
  const init = await handleMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } })
  assert.equal(init.id, 1)
  assert.equal(init.result.protocolVersion, "2025-06-18")
  assert.equal(init.result.serverInfo.name, MCP_SERVER_NAME)
  assert.equal(init.result.serverInfo.version, VERSION)
  assert.deepEqual(init.result.capabilities, { tools: {} })
  assert.ok(init.result.instructions.includes("project"))

  const initDefault = await handleMessage({ jsonrpc: "2.0", id: 2, method: "initialize", params: {} })
  assert.equal(initDefault.result.protocolVersion, "2024-11-05")

  assert.equal(await handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" }), null)
  assert.deepEqual((await handleMessage({ jsonrpc: "2.0", id: 3, method: "ping" })).result, {})

  const list = await handleMessage({ jsonrpc: "2.0", id: 4, method: "tools/list" })
  const names = list.result.tools.map((t) => t.name)
  assert.deepEqual(names, [
    "ab_lab_status",
    "ab_lab_report",
    "ab_lab_config_get",
    "ab_lab_config_set",
    "ab_lab_pause",
    "ab_lab_resume",
    "ab_lab_start",
    "ab_lab_stop",
    "ab_lab_rate",
    "ab_lab_switch_arm",
  ])
  for (const t of list.result.tools) {
    assert.equal(t.inputSchema.type, "object")
    assert.ok(t.description.length > 20)
  }
  const switchTool = list.result.tools.find((t) => t.name === "ab_lab_switch_arm")
  assert.deepEqual(switchTool.inputSchema.properties.arm.enum, ["A", "B"])

  const unknown = await handleMessage({ jsonrpc: "2.0", id: 5, method: "nope/method" })
  assert.equal(unknown.error.code, -32601)
  const badTool = await handleMessage({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "ab_lab_unknown", arguments: {} } })
  assert.equal(badTool.error.code, -32602)
})

test("MCP: tools/call для всех инструментов, project по умолчанию и явный, ошибки инструментов", async () => {
  const rpc = fakeRpc()
  const { handleMessage } = createMcpHandler({ rpc, version: VERSION, env: { AB_LAB_PROJECT: "E:/env-proj" }, cwd: "E:/cwd" })
  const call = (id, name, args) => handleMessage({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } })
  const parse = (resp) => JSON.parse(resp.result.content[0].text)

  let r = await call(1, "ab_lab_status", {})
  assert.equal(rpc.calls.at(-1).opts.project, path.resolve("E:/env-proj"))
  assert.equal(parse(r).version, VERSION)
  assert.equal(parse(r).projectDir, path.resolve("E:/env-proj"))
  assert.equal(parse(r).counts.A, 3)
  assert.equal(parse(r).counts.B, 3)

  r = await call(2, "ab_lab_status", { project: "E:/explicit" })
  assert.equal(rpc.calls.at(-1).opts.project, path.resolve("E:/explicit"))
  assert.equal(rpc.calls.at(-1).method, "status")

  r = await call(3, "ab_lab_report", { project: "E:/explicit" })
  assert.equal(parse(r).readiness.level, "first")
  r = await call(4, "ab_lab_report", { project: "E:/explicit", markdown: true })
  assert.ok(r.result.content[0].text.startsWith("# AB Lab — отчёт"))
  assert.equal(rpc.calls.at(-1).method, "report")

  r = await call(5, "ab_lab_config_get", { project: "E:/explicit" })
  assert.equal(parse(r).config.blockTokens, 150000)

  r = await call(6, "ab_lab_config_set", { project: "E:/explicit", testedPlugins: ["opencode-dcp@2.0.6", " "], blockTasks: 1, startArm: "A", paused: false })
  const saveCall = rpc.calls.at(-1)
  assert.equal(saveCall.method, "saveConfig")
  assert.deepEqual(saveCall.input, { testedPlugins: ["opencode-dcp@2.0.6"], blockTasks: 1, startArm: "A", paused: false })
  assert.equal(saveCall.opts.project, path.resolve("E:/explicit"))
  assert.equal(parse(r).ok, undefined)
  assert.equal(parse(r).version, VERSION)

  r = await call(7, "ab_lab_config_set", { project: "E:/explicit" })
  assert.equal(r.result.isError, true)
  assert.ok(r.result.content[0].text.includes("хотя бы одно поле"))

  const seq = [
    ["ab_lab_pause", {}, "pause", { paused: true }],
    ["ab_lab_resume", {}, "pause", { paused: false }],
    ["ab_lab_start", {}, "saveConfig", { enabled: true }],
    ["ab_lab_stop", {}, "stopExperiment", {}],
    ["ab_lab_switch_arm", {}, "switchArm", {}],
    ["ab_lab_switch_arm", { arm: "A" }, "switchArm", { arm: "A" }],
    ["ab_lab_switch_arm", { arm: "b" }, "switchArm", { arm: "B" }],
    ["ab_lab_rate", { rating: "bad" }, "rate", { rating: "bad" }],
  ]
  for (const [name, args, method, input] of seq) {
    const rr = await call(10, name, { project: "E:/explicit", ...args })
    assert.ok(!rr.result.isError, name)
    assert.equal(rpc.calls.at(-1).method, method)
    assert.deepEqual(rpc.calls.at(-1).input, input)
  }
  r = await call(11, "ab_lab_switch_arm", { project: "E:/explicit", arm: "C" })
  assert.equal(r.result.isError, true)
  assert.ok(r.result.content[0].text.includes("A или B"))
  r = await call(11, "ab_lab_rate", { project: "E:/explicit" })
  assert.equal(r.result.isError, true)
  assert.ok(r.result.content[0].text.includes("rating"))

  // ошибка RPC -> isError с подсказкой
  const { handleMessage: failing } = createMcpHandler({
    rpc: async () => {
      const e = new Error("RPC AB Lab не найден")
      e.hint = "Откройте проект в OpenCode."
      throw e
    },
    version: VERSION,
    env: {},
    cwd: "E:/cwd",
  })
  const fr = await failing({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "ab_lab_status", arguments: {} } })
  assert.equal(fr.result.isError, true)
  assert.ok(fr.result.content[0].text.includes("RPC AB Lab не найден"))
  assert.ok(fr.result.content[0].text.includes("Откройте проект"))
})

test("MCP e2e: bin/ab-lab-mcp.mjs по stdio с локальным mock HTTP-RPC", async () => {
  const requests = []
  await withMockServer(
    (req, res) => {
      let body = ""
      req.on("data", (c) => (body += c))
      req.on("end", () => {
        const url = new URL(req.url, "http://localhost")
        const m = /^\/api\/rpc\/u-ab-lab\/([^/]+)$/.exec(url.pathname)
        const method = m ? decodeURIComponent(m[1]) : ""
        const input = JSON.parse(body || "{}").input || {}
        requests.push({ method, input, location: url.searchParams.get("location[directory]"), auth: req.headers.authorization })
        res.setHeader("Content-Type", "application/json")
        if (method === "status") res.end(JSON.stringify({ output: makeStatus() }))
        else if (method === "saveConfig") res.end(JSON.stringify({ output: makeStatus() }))
        else if (method === "rate") res.end(JSON.stringify({ output: { ...makeStatus(), ratedTask: "s1:t1", rating: input.rating } }))
        else {
          res.statusCode = 500
          res.end(JSON.stringify({ _tag: "RpcError", type: "rpc.internal", message: "boom" }))
        }
      })
    },
    async (url) => {
      const child = spawn(process.execPath, [path.join(root, "bin", "ab-lab-mcp.mjs")], {
        cwd: root,
        env: { ...process.env, OPENCODE_SERVER_URL: url, OPENCODE_SERVER_PASSWORD: "pw", AB_LAB_PROJECT: "E:/demo/project" },
        stdio: ["pipe", "pipe", "pipe"],
      })
      let out = ""
      let err = ""
      child.stdout.on("data", (d) => (out += d.toString()))
      child.stderr.on("data", (d) => (err += d.toString()))
      const lines = [
        { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1" } } },
        { jsonrpc: "2.0", method: "notifications/initialized" },
        { jsonrpc: "2.0", id: 2, method: "tools/list" },
        { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "ab_lab_status", arguments: {} } },
        { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "ab_lab_config_set", arguments: { testedPlugins: ["opencode-dcp@2.0.6"], blockTasks: 1 } } },
        { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "ab_lab_rate", arguments: { rating: "good" } } },
        { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "ab_lab_stop", arguments: {} } },
      ]
      child.stdin.write(lines.map((l) => JSON.stringify(l)).join("\n") + "\n")
      child.stdin.end()
      const code = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("MCP child timeout\n" + err)), 15000)
        child.on("close", (c) => {
          clearTimeout(timer)
          resolve(c)
        })
      })
      assert.equal(code, 0, "exit code; stderr: " + err)
      const responses = out
        .split(/\r?\n/)
        .filter(Boolean)
        .map((l) => JSON.parse(l))
      assert.equal(responses.length, 6, "initialize + list + 4 calls (уведомление без ответа)")
      assert.equal(responses[0].id, 1)
      assert.equal(responses[0].result.serverInfo.name, MCP_SERVER_NAME)
      assert.equal(responses[1].result.tools.length, MCP_TOOLS.length)
      const status = JSON.parse(responses[2].result.content[0].text)
      assert.equal(status.projectDir, "E:/demo/project")
      const rate = JSON.parse(responses[4].result.content[0].text)
      assert.equal(rate.rating, "good")
      const stop = responses[5].result
      assert.equal(stop.isError, true, "rpc.internal -> isError")
      assert.ok(stop.content[0].text.includes("boom"))

      const byMethod = (name) => requests.filter((r) => r.method === name)
      assert.equal(byMethod("status").length, 1)
      assert.equal(byMethod("saveConfig").length, 1)
      assert.deepEqual(byMethod("saveConfig")[0].input, { testedPlugins: ["opencode-dcp@2.0.6"], blockTasks: 1 })
      assert.deepEqual(byMethod("rate")[0].input, { rating: "good" })
      assert.equal(byMethod("stopExperiment").length, 1)
      const loc = byMethod("status")[0].location
      assert.equal(loc, path.resolve("E:/demo/project"))
      assert.equal(byMethod("status")[0].auth, "Basic " + Buffer.from("opencode:pw").toString("base64"))
    },
  )
})

// ------------------------------------------------------------------ extended CLI / RPC / format / MCP coverage

test("CLI parseArgv: -h, --, булевы --flag=value, повторы опций и ошибки", () => {
  assert.deepEqual(parseArgv([]), { positionals: [], flags: {} })
  assert.equal(parseArgv(["-h"]).flags.help, true)
  assert.deepEqual(parseArgv(["-"]).positionals, ["-"])
  const p = parseArgv(["config", "set", "--start-arm", "A", "--start-arm=b", "--json=false", "--", "--not-a-flag"])
  assert.deepEqual(p.positionals, ["config", "set", "--not-a-flag"])
  assert.equal(p.flags.startArm, "b")
  assert.equal(p.flags.json, false)
  assert.equal(parseArgv(["--json=true"]).flags.json, true)
  assert.throws(() => parseArgv(["--block-tokens"]), CliError)
  assert.throws(() => parseArgv(["--json=maybe"]), (e) => e instanceof CliError && e.message.includes("true или false"))
  assert.throws(() => parseArgv(["--=x"]), CliError)
})

test("CLI buildConfigPatch: алиасы bool, пробелы/подчёркивания в числах, границы, список плагинов", () => {
  const patch = buildConfigPatch({
    plugins: ["a@1\nb@2", "a@1, c"],
    blockTokens: "1 000",
    blockTasks: "1_000",
    previewChars: "0",
    startArm: " a ",
    manageProjectConfig: "yes",
    paused: "да",
    enabled: "off",
  })
  assert.deepEqual(patch, {
    testedPlugins: ["a@1", "b@2", "c"],
    blockTokens: 1000,
    blockTasks: 1000,
    promptPreviewChars: 0,
    startArm: "A",
    manageProjectConfig: true,
    paused: true,
    enabled: false,
  })
  assert.deepEqual(buildConfigPatch({ blockTokens: "1_000_000_000", enabled: "нет", paused: "on" }), {
    blockTokens: 1000000000,
    enabled: false,
    paused: true,
  })
  for (const bad of [
    { blockTokens: "1000000001" },
    { blockTokens: "999" },
    { blockTasks: "1.5" },
    { blockTasks: "1001" },
    { previewChars: "-1" },
    { previewChars: "301" },
    { startArm: "AB" },
    { enabled: "2" },
  ]) {
    assert.throws(() => buildConfigPatch(bad), CliError, JSON.stringify(bad))
  }
})

test("CLI runCli: --json изменяющих команд, config get JSON, --md, приоритет проекта, help и ошибки", async () => {
  const seq = [
    [["pause"], "pause", { paused: true }, "Измерения приостановлены."],
    [["resume"], "pause", { paused: false }, "Измерения возобновлены."],
    [["start"], "saveConfig", { enabled: true }, "Сбор запущен."],
    [["stop"], "stopExperiment", {}, "Эксперимент остановлен"],
    [["switch-arm"], "switchArm", {}, "Плечо переключено"],
    [["switch-arm", "--arm", "B"], "switchArm", { arm: "B" }, "Плечо B включено"],
    [["switch-arm", "--arm", "A"], "switchArm", { arm: "A" }, "Плечо A включено"],
    [["rate", "5"], "rate", { rating: "5" }, "Оценка сохранена"],
  ]
  for (const [argv, method, input, message] of seq) {
    const io = capturingIo()
    const rpc = fakeRpc()
    assert.equal(await runCli(argv, { ...io, rpc, env: {}, cwd: "E:/cwd" }), 0, argv.join(" "))
    assert.equal(rpc.calls.at(-1).method, method)
    assert.deepEqual(rpc.calls.at(-1).input, input)
    assert.ok(io.out.includes(message), `${argv.join(" ")}: ${io.out.slice(0, 80)}`)

    const ioJ = capturingIo()
    const rpcJ = fakeRpc()
    assert.equal(await runCli([...argv, "--json"], { ...ioJ, rpc: rpcJ, env: {}, cwd: "E:/cwd" }), 0, argv.join(" ") + " --json")
    const parsed = JSON.parse(ioJ.out)
    assert.equal(parsed.version, VERSION)
  }
  const ioRate = capturingIo()
  assert.equal(await runCli(["rate", "bad", "--json"], { ...ioRate, rpc: fakeRpc(), env: {}, cwd: "E:/cwd" }), 0)
  const rated = JSON.parse(ioRate.out)
  assert.equal(rated.rating, "bad")
  assert.equal(rated.ratedTask, "s1:t1")

  const ioCfg = capturingIo()
  assert.equal(await runCli(["config", "get", "--json"], { ...ioCfg, rpc: fakeRpc(), env: {}, cwd: "E:/cwd" }), 0)
  const cfg = JSON.parse(ioCfg.out)
  assert.equal(cfg.config.blockTokens, 150000)
  assert.equal(cfg.summary, undefined)

  const ioCfgDefault = capturingIo()
  assert.equal(await runCli(["config"], { ...ioCfgDefault, rpc: fakeRpc(), env: {}, cwd: "E:/cwd" }), 0)
  assert.ok(ioCfgDefault.out.includes("blockTokens: 150000"))

  const ioBadCfg = capturingIo()
  assert.equal(await runCli(["config", "nope"], { ...ioBadCfg, rpc: fakeRpc(), env: {}, cwd: "E:/cwd" }), 1)
  assert.ok(ioBadCfg.err.includes("Неизвестная подкоманда config"))

  const ioMd = capturingIo()
  const rpcMd = fakeRpc((method) => (method === "report" ? { markdown: "без перевода строки" } : makeStatus()))
  assert.equal(await runCli(["report", "--md"], { ...ioMd, rpc: rpcMd, env: {}, cwd: "E:/cwd" }), 0)
  assert.equal(ioMd.out, "без перевода строки\n")

  const ioProject = capturingIo()
  const rpcProject = fakeRpc()
  const env = { AB_LAB_PROJECT: "env-proj" }
  assert.equal(await runCli(["status", "--project", "flag-proj", "--json"], { ...ioProject, rpc: rpcProject, env, cwd: "E:/base" }), 0)
  assert.equal(rpcProject.calls.at(-1).opts.project, path.resolve("E:/base", "flag-proj"))
  assert.equal(await runCli(["status", "--json"], { ...ioProject, rpc: rpcProject, env, cwd: "E:/base" }), 0)
  assert.equal(rpcProject.calls.at(-1).opts.project, path.resolve("E:/base", "env-proj"))

  for (const argv of [[], ["help"], ["-h"], ["--help"]]) {
    const ioHelp = capturingIo()
    assert.equal(await runCli(argv, ioHelp), 0)
    assert.ok(ioHelp.out.startsWith("ab-lab — CLI"), argv.join(" "))
    assert.ok(ioHelp.out.includes("mcp-config"))
  }

  const ioMcp = capturingIo()
  assert.equal(await runCli(["mcp-config"], { ...ioMcp, mcpEntry: "C:\\tools\\pkg\\bin\\ab-lab-mcp.mjs" }), 0)
  assert.equal(JSON.parse(ioMcp.out).mcp.servers["ab-lab"].command[1], "C:/tools/pkg/bin/ab-lab-mcp.mjs")
  assert.equal(JSON.parse(ioMcp.out).mcp.servers["ab-lab"].command[0], "node")
})

test("rpc-client: OPENCODE_CONFIG_DIR, битый service.json, 401/500, ответ без обёртки и ошибки fetch", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ab-lab-cli2-"))
  try {
    const dir = path.join(tmp, "custom-cfg")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, "service.json"), JSON.stringify({ password: "p", port: 28990, host: "localhost" }))
    const srv = discoverServer({ OPENCODE_CONFIG_DIR: dir }, tmp)
    assert.equal(srv.url, "http://localhost:28990")
    assert.equal(srv.password, "p")
    assert.equal(srv.source, path.join(dir, "service.json"))

    fs.writeFileSync(path.join(dir, "service.json"), "{broken")
    assert.throws(() => discoverServer({ OPENCODE_CONFIG_DIR: dir }, tmp), (e) => e instanceof RpcClientError && e.hint.includes("повреждён"))
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }

  const seen = []
  let mode = "envelope"
  await withMockServer(
    (req, res) => {
      let body = ""
      req.on("data", (c) => (body += c))
      req.on("end", () => {
        seen.push({ auth: req.headers.authorization, body: JSON.parse(body || "{}") })
        if (mode === "envelope") {
          res.setHeader("Content-Type", "application/json")
          res.end(JSON.stringify({ output: { version: VERSION } }))
        } else if (mode === "plain") {
          res.setHeader("Content-Type", "application/json")
          res.end(JSON.stringify({ ok: true, value: 42 }))
        } else if (mode === "auth") {
          res.statusCode = 401
          res.setHeader("Content-Type", "application/json")
          res.end(JSON.stringify({ _tag: "UnauthorizedError", message: "Authentication required" }))
        } else {
          res.statusCode = 500
          res.statusMessage = "Boom"
          res.end("not json")
        }
      })
    },
    async (url) => {
      const env = { OPENCODE_SERVER_URL: url, OPENCODE_SERVER_PASSWORD: "pw" }
      assert.deepEqual(await rpcCall("status", {}, { env }), { version: VERSION })
      assert.equal(seen.at(-1).auth, "Basic " + Buffer.from("opencode:pw").toString("base64"))
      assert.deepEqual(seen.at(-1).body, { input: {} })

      mode = "plain"
      assert.deepEqual(await rpcCall("status", {}, { server: { url, password: "" }, env: { OPENCODE_SERVER_URL: "http://127.0.0.1:1" } }), { ok: true, value: 42 })
      assert.equal(seen.at(-1).auth, undefined)

      mode = "auth"
      await assert.rejects(
        () => rpcCall("status", {}, { env }),
        (e) => e instanceof RpcClientError && e.status === 401 && e.message === "Authentication required" && e.hint.includes("пароль"),
      )
      mode = "boom"
      await assert.rejects(
        () => rpcCall("status", {}, { env }),
        (e) => e instanceof RpcClientError && e.status === 500 && e.message === "Boom",
      )
      await assert.rejects(
        () =>
          rpcCall("status", {}, {
            server: { url, password: "" },
            fetchImpl: async () => {
              const e = new Error("fetch failed")
              e.cause = { message: "connect ECONNREFUSED" }
              throw e
            },
          }),
        (e) => e instanceof RpcClientError && e.message.includes("ECONNREFUSED") && e.hint.includes("opencode service status"),
      )
      await assert.rejects(() => rpcCall("status", {}, { server: { url, password: "" }, fetchImpl: null }), (e) => e instanceof RpcClientError && e.message.includes("Node.js 20+"))
    },
  )
  try {
    await rpcCall("status", {}, { env: { OPENCODE_SERVER_URL: "http://127.0.0.1:1", OPENCODE_SERVER_PASSWORD: "x" }, timeoutMs: 500 })
    assert.fail("должно упасть")
  } catch (e) {
    assert.ok(e instanceof RpcClientError)
    assert.equal(e.status, 0)
    assert.ok(e.hint.includes("opencode service status"))
  }
})

test("format: остановлен/пауза/наблюдение, неизвестные плагины, blockTasks=0, отчёт без предупреждений", () => {
  const base = makeStatus()
  assert.ok(formatStatus({ ...base, enabled: false }).includes("Сбор: остановлен"))
  assert.ok(formatStatus({ ...base, paused: true }).includes("Сбор: пауза"))
  assert.ok(
    formatStatus({ ...base, experiment: { ...base.experiment, observeOnly: true } }).includes("Сбор: наблюдение (плечо A, плагины B не заданы)"),
  )
  const unknown = formatStatus({ ...base, actual: { ...base.actual, known: false, matched: false } })
  assert.ok(unknown.includes("фактические плагины: не удалось проверить"))
  assert.ok(!unknown.includes("Не загружены"))
  const zeroTasks = formatStatus({ ...base, block: { ...base.block, blockTasks: 0 } })
  assert.ok(zeroTasks.includes("2 / ∞ задач"))
  assert.ok(formatStatus({ ...base, toggle: { status: "disabled" } }).includes("manageProjectConfig=false"))
  assert.ok(formatStatus({ ...base, toggle: { status: "no-tested-plugins" } }).includes("Проектный конфиг: не требуется (проверяемые плагины не заданы)"))
  assert.ok(formatStatus({ ...base, toggle: { status: "error", message: "disk full" } }).includes("Проектный конфиг: ошибка: disk full"))
  assert.ok(!formatStatus({ ...base, warnings: [], summary: { ...base.summary, warnings: [] } }).includes("Предупреждений:"))

  const cfg = formatConfig({ ...base, config: { ...base.config, testedPlugins: [], blockTasks: 0 } })
  assert.ok(cfg.includes("Проверяемые плагины (B): не заданы"))
  assert.ok(cfg.includes("blockTasks: 0 (выключен)"))

  const s = makeSummary()
  const clean = {
    ...s,
    warnings: [],
    tasksExcluded: { mismatch: 0, unknown: 0, parallel: 0, otherExperiment: 0 },
    models: [{ model: MODEL, tasksA: 3, tasksB: 3, avgTokensPerTaskA: 50000, avgTokensPerTaskB: 30000, deltaTokensPerTask: "-40,0%" }],
  }
  const rep = formatReport(clean)
  assert.ok(rep.includes("Предупреждений нет."))
  assert.ok(!rep.includes("Исключено из сравнения"))
  assert.ok(!rep.includes("По моделям"))
  assert.ok(rep.includes("Полный отчёт"))
  assert.equal(formatReport(null), "null")
})

test("MCP: некорректные сообщения JSON-RPC, уведомления, полный config_set, rating и отсутствие rpc", async () => {
  assert.throws(() => createMcpHandler({}), /rpc function is required/)
  const rpc = fakeRpc()
  const { handleMessage } = createMcpHandler({ rpc, version: VERSION, env: {}, cwd: "E:/cwd" })

  for (const bad of [null, [], "x"]) {
    const r = await handleMessage(bad)
    assert.equal(r.error.code, -32600)
    assert.equal(r.id, null)
  }
  assert.equal(await handleMessage({ jsonrpc: "2.0", method: 123 }), null)
  const invalidWithId = await handleMessage({ jsonrpc: "2.0", id: 9, method: 123 })
  assert.equal(invalidWithId.error.code, -32600)
  assert.equal(invalidWithId.id, 9)
  assert.equal(await handleMessage({ jsonrpc: "2.0", method: "notifications/cancelled", params: {} }), null)
  assert.equal(await handleMessage({ jsonrpc: "2.0", method: "tools/list" }), null)

  const call = (name, args) => handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })
  const parse = (r) => JSON.parse(r.result.content[0].text)

  let r = await call("ab_lab_status", undefined)
  assert.equal(parse(r).version, VERSION)
  r = await call("ab_lab_report", { markdown: false })
  assert.equal(parse(r).readiness.level, "first")
  r = await call("ab_lab_rate", { rating: 5 })
  assert.deepEqual(rpc.calls.at(-1).input, { rating: "5" })
  assert.equal(parse(r).rating, "5")
  assert.equal(parse(r).ratedTask, "s1:t1")
  r = await call("ab_lab_rate", { rating: "" })
  assert.equal(r.result.isError, true)

  r = await call("ab_lab_config_set", {
    project: "E:/explicit",
    testedPlugins: ["a@1", 2, " b@2 ", ""],
    blockTokens: 200000,
    blockTasks: 0,
    startArm: "B",
    promptPreviewChars: 50,
    manageProjectConfig: false,
    paused: true,
    enabled: true,
  })
  assert.ok(!r.result.isError)
  assert.deepEqual(rpc.calls.at(-1).input, {
    testedPlugins: ["a@1", "b@2"],
    blockTokens: 200000,
    blockTasks: 0,
    startArm: "B",
    promptPreviewChars: 50,
    manageProjectConfig: false,
    paused: true,
    enabled: true,
  })
  r = await call("ab_lab_config_set", { testedPlugins: "not-an-array" })
  assert.equal(r.result.isError, true)
  const badParams = await handleMessage({ jsonrpc: "2.0", id: 2, method: "tools/call", params: [] })
  assert.equal(badParams.error.code, -32602)
})

test("MCP e2e: parse error, ping, report markdown, pause/resume/start/switch_arm/stop", async () => {
  const requests = []
  await withMockServer(
    (req, res) => {
      let body = ""
      req.on("data", (c) => (body += c))
      req.on("end", () => {
        const url = new URL(req.url, "http://localhost")
        const m = /^\/api\/rpc\/u-ab-lab\/([^/]+)$/.exec(url.pathname)
        const method = m ? decodeURIComponent(m[1]) : ""
        const input = JSON.parse(body || "{}").input || {}
        requests.push({ method, input })
        res.setHeader("Content-Type", "application/json")
        if (method === "report") res.end(JSON.stringify({ output: { markdown: "# report\n", summary: makeSummary() } }))
        else if (method === "pause") res.end(JSON.stringify({ output: makeStatus({ paused: !!input.paused }) }))
        else if (method === "saveConfig") res.end(JSON.stringify({ output: makeStatus({ enabled: !!input.enabled }) }))
        else if (method === "stopExperiment") res.end(JSON.stringify({ output: makeStatus({ enabled: false, stopped: true }) }))
        else if (method === "switchArm") res.end(JSON.stringify({ output: makeStatus({ arm: "B" }) }))
        else res.end(JSON.stringify({ output: makeStatus() }))
      })
    },
    async (url) => {
      const child = spawn(process.execPath, [path.join(root, "bin", "ab-lab-mcp.mjs")], {
        cwd: root,
        env: { ...process.env, OPENCODE_SERVER_URL: url, OPENCODE_SERVER_PASSWORD: "pw", AB_LAB_PROJECT: "E:/demo/project" },
        stdio: ["pipe", "pipe", "pipe"],
      })
      let out = ""
      let err = ""
      child.stdout.on("data", (d) => (out += d.toString()))
      child.stderr.on("data", (d) => (err += d.toString()))
      const payload = [
        "{not json",
        JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
        JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "ab_lab_report", arguments: { markdown: true } } }),
        JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "ab_lab_pause", arguments: {} } }),
        JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "ab_lab_resume", arguments: {} } }),
        JSON.stringify({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "ab_lab_start", arguments: {} } }),
        JSON.stringify({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "ab_lab_switch_arm", arguments: {} } }),
        JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "ab_lab_stop", arguments: {} } }),
      ].join("\n")
      child.stdin.end(payload + "\n")
      const code = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("MCP child timeout\n" + err)), 15000)
        child.on("close", (c) => {
          clearTimeout(timer)
          resolve(c)
        })
      })
      assert.equal(code, 0, "exit code; stderr: " + err)
      const responses = out
        .split(/\r?\n/)
        .filter(Boolean)
        .map((l) => JSON.parse(l))
      assert.equal(responses.length, 8)
      assert.equal(responses[0].id, null)
      assert.equal(responses[0].error.code, -32700)
      assert.deepEqual(responses[1].result, {})
      assert.equal(responses[2].result.content[0].text, "# report\n")
      assert.equal(JSON.parse(responses[3].result.content[0].text).paused, true)
      assert.equal(JSON.parse(responses[4].result.content[0].text).paused, false)
      assert.equal(JSON.parse(responses[5].result.content[0].text).enabled, true)
      assert.equal(JSON.parse(responses[6].result.content[0].text).arm, "B")
      assert.equal(JSON.parse(responses[7].result.content[0].text).enabled, false)
      assert.deepEqual(
        requests.map((x) => x.method),
        ["report", "pause", "pause", "saveConfig", "switchArm", "stopExperiment"],
      )
    },
  )
})

test("документация: docs/VERIFICATION.md есть и связана из README, CONTRIBUTING, PUBLISHING", () => {
  const verification = fs.readFileSync(path.join(root, "docs", "VERIFICATION.md"), "utf8")
  for (const needle of ["npm test", "PASS", "UNKNOWN", "ab-lab", "ab-lab-mcp", "OpenCode Desktop"]) {
    assert.ok(verification.includes(needle), `docs/VERIFICATION.md содержит ${needle}`)
  }
  for (const rel of ["README.md", "CONTRIBUTING.md", "PUBLISHING.md", "docs/API.md"]) {
    assert.ok(fs.readFileSync(path.join(root, rel), "utf8").includes("docs/VERIFICATION.md"), `${rel} ссылается на docs/VERIFICATION.md`)
  }
})

// ------------------------------------------------------------------ package / guard

test("пакет 0.3.0: bin-точки входа, files, зависимости и документация API", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"))
  assert.equal(pkg.version, VERSION)
  assert.deepEqual(pkg.bin, { "ab-lab": "bin/ab-lab.mjs", "ab-lab-mcp": "bin/ab-lab-mcp.mjs" })
  assert.deepEqual(Object.keys(pkg.dependencies), ["@opencode/plugin"])
  for (const entry of ["src", "gui", "bin", "docs", "examples", "LICENSE", "CREDITS.md", "CONTRIBUTING.md", "README.md", "CHANGELOG.md", "scripts/sync-version.mjs"]) {
    assert.ok(pkg.files.includes(entry), `files включает ${entry}`)
  }
  assert.equal(readVersion(), VERSION)
  const cliPath = path.join(root, "bin", "ab-lab.mjs")
  const mcpPath = mcpEntryPath()
  for (const p of [cliPath, mcpPath]) {
    const src = fs.readFileSync(p, "utf8")
    assert.ok(src.startsWith("#!/usr/bin/env node"), "shebang: " + p)
  }
  // bin/: только встроенные node:* и относительные импорты, без сторонних зависимостей
  const binFiles = []
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.(mjs|js)$/.test(e.name)) binFiles.push(p)
    }
  }
  walk(path.join(root, "bin"))
  assert.ok(binFiles.length >= 5)
  for (const f of binFiles) {
    const src = fs.readFileSync(f, "utf8")
    for (const m of src.matchAll(/^\s*import\s+(?:[^'"]*?\s+from\s+)?["']([^"']+)["']/gm)) {
      const spec = m[1]
      assert.ok(spec.startsWith("node:") || spec.startsWith("./") || spec.startsWith("../"), `${path.relative(root, f)}: недопустимый импорт ${spec}`)
      if (spec.startsWith("node:") && spec !== "node:http") {
        // bin не должен запускать процессы/сеть наружу; допустимые встроенные модули:
        assert.ok(["node:fs", "node:os", "node:path", "node:url", "node:readline", "node:crypto"].includes(spec), `${path.relative(root, f)}: неожиданный модуль ${spec}`)
      }
    }
  }
  const docs = fs.readFileSync(path.join(root, "docs", "API.md"), "utf8")
  for (const needle of ["/api/rpc/u-ab-lab", "location[directory]", "ab-lab status", "ab-lab-mcp", "ab_lab_status", "ab_lab_config_set", "OPENCODE_SERVER_URL"]) {
    assert.ok(docs.includes(needle), `docs/API.md содержит ${needle}`)
  }
})
