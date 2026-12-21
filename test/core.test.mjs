import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
  VERSION,
  MANAGED_MARKER,
  DEFAULT_CONFIG,
  stripJsonc,
  parseJsonc,
  normalizeConfig,
  packageName,
  activeTestedPlugins,
  projectKey,
  initialState,
  normalizeState,
  addBlockTokens,
  needsRotation,
  rotateArm,
  classifyProjectConfig,
  expectedManagedConfig,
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
  summarizeArm,
  buildReport,
  AI_ANALYSIS_PROMPT,
} from "../src/core.mjs"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, "..")

const CFG = normalizeConfig({ testedPlugins: ["@tarquinen/opencode-dcp@3.2.2"], blockTokens: 1000 })

function run(events, runtime = createRuntime()) {
  for (const ev of events) applyEvent(runtime, ev)
  return runtime
}

function fullSession({
  id = "s1",
  arm = "A",
  prompts = [{ t: 1000, text: "почини баг" }],
  steps = [{ t: 1100, input: 100, output: 20, reasoning: 5, cacheRead: 300, cacheWrite: 10, cost: 0, latencyMs: 500 }],
  tools = [{ t: 1150, chars: 1000, ok: true }],
  idleAt = 2000,
  model = "opencode-go/deepseek-v4.1-flash",
} = {}) {
  const evs = [{ t: 500, type: "session.created", sessionID: id, arm, model, directory: "E:/p", title: "T" }]
  let ti = 0
  prompts.forEach((p, i) => {
    evs.push({ t: p.t, type: "prompt", sessionID: id, preview: p.text, chars: p.text.length })
    const s = steps[i] || steps[steps.length - 1]
    evs.push({ t: p.t + 100, type: "step", sessionID: id, sub: false, ...s, error: false, model })
    for (const tl of tools) evs.push({ t: p.t + 120, type: "tool", sessionID: id, sub: false, name: "shell", ...tl })
  })
  evs.push({ t: idleAt, type: "session.final", sessionID: id })
  return evs
}

// ------------------------------------------------------------------ JSONC / config

test("parseJsonc: комментарии, URL в строках и висячие запятые", () => {
  const src = `{
    // комментарий
    "$schema": "https://opencode.ai/config.json",
    /* блочный комментарий */
    "a": 1, // хвост
    "b": [1, 2, 3,],
  }`
  const o = parseJsonc(src)
  assert.equal(o.$schema, "https://opencode.ai/config.json")
  assert.equal(o.a, 1)
  assert.deepEqual(o.b, [1, 2, 3])
  assert.ok(!stripJsonc(src).includes("комментарий"))
})

test("parseJsonc: // внутри строки не считается комментарием", () => {
  const o = parseJsonc('{"url": "https://example.test/a//b", "x": 1}')
  assert.equal(o.url, "https://example.test/a//b")
})

test("normalizeConfig: значения по умолчанию и ограничения", () => {
  const d = normalizeConfig(undefined)
  assert.deepEqual(d, DEFAULT_CONFIG)
  assert.equal(d.testedPlugins.length, 0)
  const c = normalizeConfig({ testedPlugins: [" a@1 ", "a@1", "", 5, "b"], blockTokens: 10, promptPreviewChars: 9999, startArm: "B", enabled: false })
  assert.deepEqual(c.testedPlugins, ["a@1", "b"])
  assert.equal(c.blockTokens, 1000)
  assert.equal(c.promptPreviewChars, 300)
  assert.equal(c.startArm, "B")
  assert.equal(c.enabled, false)
  assert.equal(normalizeConfig({ blockTokens: "abc" }).blockTokens, DEFAULT_CONFIG.blockTokens)
})

test("packageName: scoped, версии, git-спецификации", () => {
  assert.equal(packageName("opencode-handoff@0.7.0"), "opencode-handoff")
  assert.equal(packageName("@tarquinen/opencode-dcp@3.2.2"), "@tarquinen/opencode-dcp")
  assert.equal(packageName("@tarquinen/opencode-dcp"), "@tarquinen/opencode-dcp")
  assert.equal(packageName("opencode-snip@latest"), "opencode-snip")
  assert.equal(packageName("github:acme/plugin#v1"), "github:acme/plugin")
})

test("activeTestedPlugins: находит активные плагины и игнорирует упавшие", () => {
  const list = [
    { id: "u-ab-lab", source: { type: "local", path: "E:/x" }, state: { status: "active" } },
    { id: "@tarquinen/opencode-dcp", source: { type: "package", target: "@tarquinen/opencode-dcp", version: "3.2.2" }, state: { status: "active" } },
    { id: "opencode-snip", source: { type: "package", target: "opencode-snip", version: "3.0.1" }, state: { status: "failed", error: "x" } },
    { source: { type: "local", path: "C:/p/opencode-mem" }, state: { status: "active" } },
  ]
  const tested = ["@tarquinen/opencode-dcp@3.2.2", "opencode-snip@3.0.1", "opencode-mem@3", "opencode-handoff@0.7.0"]
  assert.deepEqual(activeTestedPlugins(list, tested), ["@tarquinen/opencode-dcp", "opencode-mem"])
  assert.deepEqual(activeTestedPlugins({ data: list }, ["opencode-snip"]), [])
  assert.deepEqual(activeTestedPlugins(null, tested), [])
})

test("projectKey: стабильный ключ, не зависит от слэшей и регистра", () => {
  const a = projectKey("C:\\work\\demo-project")
  const b = projectKey("c:/work/demo-project/")
  assert.equal(a, b)
  assert.match(a, /^demo-project-[0-9a-f]{10}$/)
  assert.notEqual(a, projectKey("C:/work/other-project"))
})

// ------------------------------------------------------------------ arms & state

test("плечи: накопление токенов, переключение после порога, сброс счётчика", () => {
  let state = initialState(CFG, 1)
  assert.equal(state.arm, "A")
  state = addBlockTokens(state, CFG, 400, 2)
  assert.equal(state.tokensInBlock, 400)
  assert.equal(needsRotation(state, CFG), false)
  state = addBlockTokens(state, CFG, 600, 3)
  assert.equal(state.tokensInBlock, 1000)
  assert.equal(needsRotation(state, CFG), true)
  const r = rotateArm(state, CFG, 4)
  assert.equal(r.switched, true)
  assert.equal(r.from, "A")
  assert.equal(r.to, "B")
  assert.equal(r.state.arm, "B")
  assert.equal(r.state.tokensInBlock, 0)
  assert.equal(r.state.blockIndex, 1)
  assert.equal(r.state.switches, 1)
  assert.equal(r.state.lastSwitchAt, 4)
  // второй блок: B -> A
  let s2 = addBlockTokens(r.state, CFG, 1000, 5)
  const r2 = rotateArm(s2, CFG, 6)
  assert.equal(r2.to, "A")
  assert.equal(r2.state.blockIndex, 2)
  assert.equal(r2.state.switches, 2)
})

test("плечи: без тестовых плагинов переключения нет", () => {
  const cfg = normalizeConfig({ testedPlugins: [], blockTokens: 1000, startArm: "B" })
  let state = initialState(cfg, 1)
  assert.equal(state.arm, "A")
  state = addBlockTokens(state, cfg, 999999, 2)
  assert.equal(state.tokensInBlock, 0)
  assert.equal(needsRotation(state, cfg), false)
  const r = rotateArm({ ...state, tokensInBlock: 999999 }, cfg, 3)
  assert.equal(r.switched, false)
  assert.equal(r.state.arm, "A")
})

test("normalizeState: битое состояние -> начальное; без тестовых плагинов плечо A", () => {
  assert.deepEqual(normalizeState(null, CFG, 10).arm, "A")
  assert.equal(normalizeState({ version: 99, arm: "B" }, CFG, 10).arm, "A")
  const cfgNo = normalizeConfig({ testedPlugins: [] })
  assert.equal(normalizeState({ version: 1, arm: "B", tokensInBlock: 500 }, cfgNo, 10).arm, "A")
  assert.equal(normalizeState({ version: 1, arm: "B", tokensInBlock: 500 }, cfgNo, 10).tokensInBlock, 0)
  assert.equal(normalizeState({ version: 1, arm: "B", tokensInBlock: 500, blockIndex: 2, switches: 2 }, CFG, 10).tokensInBlock, 500)
})

// ------------------------------------------------------------------ managed config

test("управляемый проектный конфиг: метка, плечо A/B, защита от чужого файла", () => {
  const a = expectedManagedConfig("A", CFG)
  const b = expectedManagedConfig("B", CFG)
  assert.ok(a.includes(MANAGED_MARKER))
  assert.ok(b.includes(MANAGED_MARKER))
  assert.match(a, /"plugins": \[\]/)
  assert.match(b, /"plugins": \["@tarquinen\/opencode-dcp@3\.2\.2"\]/)
  assert.equal(classifyProjectConfig(null), "absent")
  assert.equal(classifyProjectConfig(a), "managed")
  assert.equal(classifyProjectConfig('{ "model": "x" }'), "foreign")
  // содержимое — валидный JSONC с комментариями и пустым/непустым списком
  assert.deepEqual(parseJsonc(a).plugins, [])
  assert.deepEqual(parseJsonc(b).plugins, ["@tarquinen/opencode-dcp@3.2.2"])
})

// ------------------------------------------------------------------ reducer

test("свёртка: задача = запрос пользователя -> idle; повторный запрос закрывает прошлую задачу", () => {
  const rt = run(
    fullSession({
      prompts: [
        { t: 1000, text: "первая задача" },
        { t: 3000, text: "вторая задача" },
      ],
      steps: [
        { input: 100, output: 20, reasoning: 5, cacheRead: 300, cacheWrite: 10, cost: 0, latencyMs: 500 },
        { input: 200, output: 30, reasoning: 0, cacheRead: 400, cacheWrite: 0, cost: 0, latencyMs: 700 },
      ],
      tools: [{ chars: 1000, ok: true }],
      idleAt: 5000,
    }),
  )
  // до idle задачи ещё открыты
  const evs = fullSession()
  const partial = run(evs.slice(0, 3))
  assert.equal(finalizedTasks(partial).length, 0)

  const tasks = finalizedTasks(rt)
  assert.equal(tasks.length, 2)
  assert.equal(tasks[0].promptPreview, "первая задача")
  assert.equal(tasks[0].arm, "A")
  assert.equal(tasks[0].totalTokens, 100 + 20 + 5 + 300 + 10)
  assert.equal(tasks[0].steps, 1)
  assert.equal(tasks[0].toolCalls, 1)
  assert.equal(tasks[0].toolOutputChars, 1000)
  assert.equal(tasks[0].latencyMs, 3000 - 1000)
  assert.equal(tasks[1].totalTokens, 200 + 30 + 0 + 400 + 0)
  assert.equal(tasks[1].latencyMs, 5000 - 3000)
  assert.equal(tasks[1].steps, 1)
})

test("свёртка: idle без открытой задачи ничего не ломает; продолжение сессии после idle", () => {
  const rt = createRuntime()
  run(fullSession({ id: "s2", idleAt: 2000 }), rt)
  // повторный idle
  applyEvent(rt, { t: 2100, type: "session.final", sessionID: "s2" })
  assert.equal(finalizedTasks(rt).length, 1)
  // продолжение той же сессии: новый запрос -> задача 2 -> idle
  applyEvent(rt, { t: 3000, type: "prompt", sessionID: "s2", preview: "ещё", chars: 4 })
  assert.equal(finalizedTasks(rt).length, 1) // новая задача ещё открыта
  applyEvent(rt, { t: 3100, type: "step", sessionID: "s2", sub: false, input: 50, output: 10, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0, latencyMs: 100, error: false })
  assert.equal(finalizedTasks(rt).length, 1)
  applyEvent(rt, { t: 4000, type: "session.final", sessionID: "s2" })
  const tasks = finalizedTasks(rt)
  assert.equal(tasks.length, 2)
  assert.equal(tasks[1].totalTokens, 60)
  assert.equal(tasks[1].latencyMs, 1000)
})

test("свёртка: субагентские шаги входят в токены задачи и сессии, но не в steps", () => {
  const rt = run([
    { t: 1, type: "session.created", sessionID: "r", arm: "B", model: "m" },
    { t: 2, type: "prompt", sessionID: "r", preview: "p", chars: 1 },
    { t: 3, type: "step", sessionID: "r", sub: false, input: 100, output: 10, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0.01, latencyMs: 100, error: false },
    { t: 4, type: "step", sessionID: "r", sub: true, input: 500, output: 50, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0.02, latencyMs: 200, error: false },
    { t: 5, type: "tool", sessionID: "r", sub: true, name: "read", chars: 300, ok: false },
    { t: 6, type: "aux", sessionID: "r", source: "title", tokens: 42, cost: 0.001 },
    { t: 7, type: "session.final", sessionID: "r" },
  ])
  const t = finalizedTasks(rt)[0]
  assert.equal(t.steps, 1)
  assert.equal(t.subSteps, 1)
  assert.equal(t.totalTokens, 110 + 550)
  assert.equal(t.subTokens, 550)
  assert.equal(t.toolErrors, 1)
  const [s] = allSessionRows(rt)
  assert.equal(s.arm, "B")
  assert.equal(s.subSteps, 1)
  assert.equal(s.auxTokens, 42)
  assert.equal(s.totalTokens, 660)
})

test("свёртка: session.observe ставит флаг несовпадения плеча", () => {
  const rt = run([
    { t: 1, type: "session.created", sessionID: "x", arm: "A" },
    { t: 2, type: "session.observe", sessionID: "x", armMismatch: true, activeTested: ["pkg"] },
  ])
  assert.equal(allSessionRows(rt)[0].armMismatch, true)
  assert.deepEqual(allSessionRows(rt)[0].activeTested, ["pkg"])
})

test("replay: rebuildRuntime из журнала даёт те же задачи", () => {
  const events = [...fullSession({ id: "s1" }), ...fullSession({ id: "s2", arm: "B", prompts: [{ t: 6000, text: "b" }], idleAt: 7000 })]
  const direct = run(events)
  const replayed = rebuildRuntime(events.map((e) => JSON.parse(JSON.stringify(e))))
  const a = finalizedTasks(direct)
  const b = finalizedTasks(replayed)
  assert.equal(a.length, b.length)
  assert.equal(a.length, 2)
  assert.deepEqual(a.map((t) => [t.id, t.totalTokens, t.arm]), b.map((t) => [t.id, t.totalTokens, t.arm]))
})

test("вспомогательные функции: preview, contentChars, tokenFields, modelLabel", () => {
  assert.equal(makePromptPreview("  привет   мир \n опять ", 10), "привет мир…")
  assert.equal(makePromptPreview("коротко", 60), "коротко")
  assert.equal(makePromptPreview("текст", 0), "")
  assert.equal(contentChars([{ type: "text", text: "abcd" }, { type: "image", data: "xx" }]) >= 4, true)
  assert.equal(contentChars("abc"), 3)
  assert.deepEqual(tokenFields({ input: 10, output: 5, reasoning: 2, cache: { read: 7, write: 3 } }), { input: 10, output: 5, reasoning: 2, cacheRead: 7, cacheWrite: 3 })
  assert.equal(sumTokens(tokenFields({ input: 10, cache: { read: 5 } })), 15)
  assert.equal(modelLabel({ providerID: "opencode-go", id: "deepseek-v4.1-flash" }), "opencode-go/deepseek-v4.1-flash")
  assert.equal(modelLabel(null), null)
})

// ------------------------------------------------------------------ report

test("отчёт: пустой ран -> предупреждения и запрос для ИИ", () => {
  const cfg = normalizeConfig({ testedPlugins: [] })
  const state = initialState(cfg, 1)
  const { markdown, summary } = buildReport({ config: cfg, state, runtime: createRuntime(), generatedAt: 1734800000000, projectDir: "E:/p", version: VERSION, toggle: { status: "no-tested-plugins" } })
  assert.ok(markdown.includes("AB Lab"))
  assert.ok(markdown.includes("Запрос для ИИ-анализа"))
  assert.ok(markdown.includes(AI_ANALYSIS_PROMPT.split("\n")[0]))
  assert.ok(summary.warnings.some((w) => w.includes("Тестовые плагины не заданы")))
  assert.ok(summary.warnings.some((w) => w.includes("Мало данных")))
  assert.equal(summary.verdict, "недостаточно данных для вывода")
  assert.equal(summary.tasksIncluded, 0)
})

test("отчёт: 3 задачи A и 3 задачи B -> достаточно данных, разница считается, чужие модели ловятся", () => {
  const cfg = normalizeConfig({ testedPlugins: ["@tarquinen/opencode-dcp@3.2.2"], blockTokens: 100000 })
  const state = { ...initialState(cfg, 1), arm: "B", tokensInBlock: 500 }
  const rt = createRuntime()
  for (let i = 0; i < 3; i++) {
    run(fullSession({ id: `a${i}`, arm: "A", prompts: [{ t: 1000 + i * 1000, text: `A ${i}` }], steps: [{ input: 1000, output: 100, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0, latencyMs: 1000 }], tools: [], idleAt: 1500 + i * 1000 }), rt)
    run(fullSession({ id: `b${i}`, arm: "B", prompts: [{ t: 5000 + i * 1000, text: `B ${i}` }], steps: [{ input: 500, output: 50, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0, latencyMs: 800 }], tools: [], idleAt: 5500 + i * 1000 }), rt)
  }
  applyEvent(rt, { t: 1, type: "session.created", sessionID: "a0x", arm: "A" })
  run([{ t: 2, type: "session.observe", sessionID: "a0x", armMismatch: false }], rt)
  const { markdown, summary } = buildReport({ config: cfg, state, runtime: rt, generatedAt: 1734800000000, projectDir: "E:/p", version: VERSION, toggle: { status: "unchanged" } })
  assert.equal(summary.arms.A.tasks, 3)
  assert.equal(summary.arms.B.tasks, 3)
  assert.equal(summary.arms.A.avgTokensPerTask, 1100)
  assert.equal(summary.arms.B.avgTokensPerTask, 550)
  assert.equal(summary.delta.avgTokensPerTask, "-50,0%")
  assert.equal(summary.warnings.some((w) => w.includes("Мало данных")), false)
  assert.ok(summary.verdict.includes("достаточно"))
  assert.ok(markdown.includes("| Задач / сессий | 3 / 3 | 3 / 3 |"))
  assert.ok(markdown.includes("| Доля попаданий в кэш, % | 0,0% | 0,0% | 0,0 п.п. |"))
  assert.ok(markdown.includes("A 0"))
  assert.ok(markdown.includes("B 0"))
  // разные модели -> предупреждение
  run(fullSession({ id: "b9", arm: "B", model: "other/model", prompts: [{ t: 90000, text: "b9" }], tools: [], idleAt: 91000 }), rt)
  const r2 = buildReport({ config: cfg, state, runtime: rt, generatedAt: 2, projectDir: "E:/p", version: VERSION })
  assert.ok(r2.summary.warnings.some((w) => w.includes("разные модели")))
})

test("отчёт: несовпадение плеча и чужие символы в запросе", () => {
  const cfg = normalizeConfig({ testedPlugins: ["pkg@1.0.0"], blockTokens: 100000 })
  const rt = createRuntime()
  run(fullSession({ id: "s1", arm: "A", prompts: [{ t: 1000, text: "a | b" }], tools: [], idleAt: 2000 }), rt)
  run([{ t: 100, type: "session.observe", sessionID: "s1", armMismatch: true, activeTested: ["pkg"] }], rt)
  const { markdown, summary } = buildReport({ config: cfg, state: initialState(cfg, 1), runtime: rt, generatedAt: 1, projectDir: "E:/p", version: VERSION })
  assert.ok(summary.warnings.some((w) => w.includes("Несовпадение плеча")))
  assert.ok(markdown.includes("a \\| b"))
  const arm = summarizeArm(finalizedTasks(rt), allSessionRows(rt), "A")
  assert.equal(arm.tasks, 1)
  assert.equal(arm.cacheHitPct, 300 / (100 + 300) * 100)
})

// ------------------------------------------------------------------ privacy / dependency guard

test("защита: в исходниках плагина нет сети, запуска процессов и eval; зависимость только @opencode/plugin", () => {
  const files = ["src/index.ts", "src/core.mjs"]
  const bad = [/fetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /node:http/, /node:https/, /node:net\b/, /node:dgram/, /child_process/, /Bun\.spawn/, /Bun\.\$/, /execSync/, /\bspawn\s*\(/, /\beval\s*\(/, /new Function\s*\(/]
  for (const rel of files) {
    const src = fs.readFileSync(path.join(root, rel), "utf8")
    for (const re of bad) assert.equal(re.test(src), false, `${rel} содержит запрещённый вызов ${re}`)
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"))
  assert.deepEqual(Object.keys(pkg.dependencies), ["@opencode/plugin"])
  assert.equal(pkg.scripts.postinstall, undefined)
  assert.equal(pkg.scripts.install, undefined)
  assert.equal(pkg.scripts.prepare, undefined)
})
