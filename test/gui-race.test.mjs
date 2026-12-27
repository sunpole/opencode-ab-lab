import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import Module from "node:module"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

// Mock UI host for gui/init.js (contract 1.22): reproduces the project-switch race
// without OpenCode Desktop: an action started in project A must not overwrite
// project B's panel when it resolves after Sessions.RoutedChanged.
test("GUI: ответ действия из проекта A после переключения на B не затирает данные B", async (t) => {
  const ru = JSON.parse(fs.readFileSync(path.join(root, "gui", "locales", "ru.json"), "utf8"))
  const makeNode = (type, props, kids) => ({ type, props: props || {}, kids: kids || [] })
  const ui = {}
  for (const t of ["box", "row", "col", "text", "badge", "button", "iconButton", "spacer", "tabs", "collapsible", "field", "markdown", "progressBar", "icon", "surface", "frame"]) {
    ui[t] = (a, b, c) => {
      if ((t === "text" || t === "badge" || t === "markdown" || t === "icon") && typeof a === "string") return makeNode(t, b || {}, [a])
      return makeNode(t, typeof a === "object" && a !== null ? a : b || {}, Array.isArray(b) ? b : c || [])
    }
  }
  ui.hex = (x) => x
  ui.each = () => []

  let panelSpec = null
  let setupFn = null
  const rpcLog = []
  const routedHandlers = []
  let current = "A"
  const sessions = {
    sesA: { id: "sesA", directory: "F:/projA" },
    sesB: { id: "sesB", directory: "F:/projB" },
  }
  let resolvePause = null
  const baseStatus = (name, tokens, arm) => ({
    ok: true,
    version: "test",
    rpcVersion: 1,
    dataVersion: 2,
    projectDir: `F:/proj${name}`,
    dataDir: `C:/data${name}`,
    enabled: true,
    paused: false,
    config: { enabled: true, testedPlugins: ["x@1"], blockTokens: 150000, blockTasks: 5, startArm: "A", manageProjectConfig: true, promptPreviewChars: 0, paused: false },
    experiment: { id: `exp-${name}`, observeOnly: false, testedPlugins: ["x@1"] },
    arm,
    switches: 0,
    block: { index: 0, tokens, blockTokens: 150000, tasks: 1, blockTasks: 5, tokensPct: 1, tasksPct: 20 },
    toggle: { status: "unchanged" },
    summary: {
      arms: {
        A: { tasks: 1, sessions: 1, totalTokens: tokens, freshTokens: 50, avgTokensPerTask: tokens, avgFreshPerTask: 50, avgCacheRead: 0, avgLatencyMs: 100, avgErrorSteps: 0, avgToolErrors: 0, rated: 0, good: 0, bad: 0 },
        B: { tasks: 0, sessions: 0, totalTokens: 0, freshTokens: 0, avgTokensPerTask: 0, avgFreshPerTask: 0, avgCacheRead: 0, avgLatencyMs: 0, avgErrorSteps: 0, avgToolErrors: 0, rated: 0, good: 0, bad: 0 },
      },
      delta: {},
      readiness: { level: "insufficient", label: "мало" },
      warnings: [],
      tasksExcluded: { mismatch: 0, unknown: 0, parallel: 0, otherExperiment: 0 },
      tasksTotalInExperiment: 1,
      tasksIncluded: 1,
    },
  })
  const statusA = baseStatus("A", 111, "A")
  const statusB = baseStatus("B", 222, "B")

  const ctx = {
    CreateSignal: () => ({ Version: () => 0, Fire: () => {} }),
    CreateEditor: (initial) => {
      let text = initial
      return { Text: () => text, SetText: (t) => { text = t }, Changed: { Connect: () => {} } }
    },
    BindHotState: () => {},
    GetService: (name) => {
      if (name === "I18n") return { T: (k) => ru[k] || k, Locale: () => ({ id: "ru" }), Changed: { Connect: () => {} } }
      if (name === "Server") {
        return {
          RpcAsync: async (_id, method, input, opts) => {
            const dir = opts && opts.directory ? opts.directory : "NONE"
            rpcLog.push({ method, dir, input })
            if (method === "status") return { ok: true, json: { output: dir === "F:/projA" ? statusA : statusB } }
            if (method === "report") return { ok: false, status: 500, error: "no report" }
            if (method === "pause") return await new Promise((res) => { resolvePause = (v) => res({ ok: true, json: { output: v } }) })
            return { ok: true, json: { output: dir === "F:/projA" ? statusA : statusB } }
          },
          Connected: { Connect: () => {} },
        }
      }
      if (name === "Composer") return { Directory: () => (current === "A" ? "F:/projA" : "F:/projB") }
      if (name === "Sessions") {
        return {
          Routed: () => sessions[current === "A" ? "sesA" : "sesB"],
          Get: (id) => sessions[id] || null,
          RoutedChanged: { Connect: (fn) => routedHandlers.push(fn) },
        }
      }
      if (name === "Layout") return { OpenPanel: () => {} }
      if (name === "System") return { Reveal: () => {}, CopyText: () => {} }
      if (name === "Theme") return { Current: () => ({ id: "dark", scheme: "dark" }), Changed: { Connect: () => {} } }
      if (name === "App") return { VisibilityChanged: { Connect: () => {} } }
      return {}
    },
    AddSlot: () => {},
    AddPanel: (spec) => { panelSpec = spec },
    AddCommand: () => {},
    Disposing: { Connect: () => {} },
  }

  const originalLoad = Module._load
  const originalTask = globalThis.task
  Module._load = function (request, parent, isMain) {
    if (request === "@opencode/plugin") return { defineWindow: (setup) => { setupFn = setup; return {} } }
    if (request === "@opencode/ui") return ui
    return originalLoad.apply(this, arguments)
  }
  globalThis.task = {
    spawn: (fn) => { Promise.resolve().then(fn).catch(() => {}); return { cancel() {} } },
    defer: (fn) => { Promise.resolve().then(fn).catch(() => {}); return { cancel() {} } },
    delay: () => ({ cancel() {} }),
    cancel: () => {},
  }
  t.after(() => { globalThis.task = originalTask })
  try {
    const guiPath = path.join(root, "gui", "init.js")
    const mod = new Module(guiPath)
    mod.filename = guiPath
    mod.paths = Module._nodeModulePaths(path.dirname(guiPath))
    mod._compile(fs.readFileSync(guiPath, "utf8"), guiPath)
    setupFn(ctx)
  } finally {
    Module._load = originalLoad
  }
  const view = { Memo: (_k, _v, fn) => fn(), Handler: (fn) => fn }
  const flush = async (n = 30) => { for (let i = 0; i < n; i++) await Promise.resolve() }
  const findButton = (node, key, out = []) => {
    if (!node || typeof node !== "object") return out
    if (node.type === "button" && node.props && node.props.key === key) out.push(node)
    for (const child of node.kids || []) findButton(child, key, out)
    return out
  }
  const findAny = (node, type, out = []) => {
    if (!node || typeof node !== "object") return out
    if (node.type === type) out.push(node)
    for (const child of node.kids || []) findAny(child, type, out)
    return out
  }
  const texts = (node, out = []) => {
    if (!node || typeof node !== "object") return out
    if (node.type === "text" && node.kids && typeof node.kids[0] === "string") out.push(node.kids[0])
    for (const child of node.kids || []) texts(child, out)
    return out
  }
  const panelText = (sessionId) => texts(panelSpec.render(view, { sessionId })).join(" | ")

  await flush()
  const initial = panelText("sesA")
  assert.ok(initial.includes("111"), "исходная панель проекта A показывает его данные")

  const pauseButton = findButton(panelSpec.render(view, { sessionId: "sesA" }), "ab-lab:pause")[0]
  assert.ok(pauseButton, "кнопка паузы найдена")
  pauseButton.props.onPress()
  await flush(3)
  assert.equal(typeof resolvePause, "function", "RPC паузы проекта A ожидает ответа")

  current = "B"
  for (const handler of routedHandlers) handler()
  await flush(40)
  const afterSwitch = panelText("sesB")
  assert.ok(afterSwitch.includes("222"), "после переключения проект B показывает свои данные")
  assert.equal(afterSwitch.includes("111"), false)
  const logIndexAfterSwitch = rpcLog.length

  // Старое действие проекта A завершилось уже после переключения на проект B.
  resolvePause(statusA)
  await flush(60)
  const finalText = panelText("sesB")
  assert.ok(finalText.includes("222"), "панель проекта B сохраняет данные B после ответа старого действия A")
  assert.equal(finalText.includes("111"), false, "данные проекта A не должны попадать в панель проекта B")
  const lateCalls = rpcLog.slice(logIndexAfterSwitch)
  assert.equal(lateCalls.some((call) => call.dir === "F:/projA"), false, "устаревшее действие A не запускает запросы к проекту A после переключения")

  // 0.4.2: две компактные кнопки плеч A/B в строке вкладок (шапке панели) и в «Диагностике»; кнопка передаёт выбранное плечо в switchArm.
  const ov = panelSpec.render(view, { sessionId: "sesB" })
  const armA = findButton(ov, "ab-lab:arm-a")[0]
  const armB = findButton(ov, "ab-lab:arm-b")[0]
  assert.ok(armA && armB, "в шапке панели рядом с вкладками есть кнопки A и B")
  assert.equal(armA.props.text, "A")
  assert.equal(armB.props.text, "B")
  assert.equal(armB.props.disabled, true, "текущее плечо B подсвечено и не нажимается повторно")
  assert.equal(armA.props.disabled, false, "другое плечо A доступно")
  const logBeforeArm = rpcLog.length
  armA.props.onPress()
  await flush(8)
  const switchCall = rpcLog.slice(logBeforeArm).find((call) => call.method === "switchArm")
  assert.ok(switchCall, "кнопка A вызывает switchArm")
  assert.deepEqual(switchCall.input, { arm: "A" }, "switchArm получает выбранное плечо A")
  assert.equal(switchCall.dir, "F:/projB")
  const topNotice = texts(panelSpec.render(view, { sessionId: "sesB" })).join(" | ")
  assert.ok(topNotice.includes("Плечо A включено"), "уведомление о переключении из шапки видно сразу")

  const tabs = findAny(panelSpec.render(view, { sessionId: "sesB" }), "tabs")[0]
  tabs.props.onChange({ value: "settings" })
  const settings = panelSpec.render(view, { sessionId: "sesB" })
  assert.ok(findButton(settings, "ab-lab:arm-a")[0] && findButton(settings, "ab-lab:arm-b")[0], "кнопки A/B остаются в шапке и на вкладке «Настройки»")
  assert.ok(findButton(settings, "ab-lab:diag-a")[0] && findButton(settings, "ab-lab:diag-b")[0], "в «Диагностике» тоже две кнопки A и B")
})
