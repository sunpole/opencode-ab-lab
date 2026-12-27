import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
  VERSION,
  DATA_VERSION,
  RPC_VERSION,
  MANAGED_MARKER,
  DEFAULT_CONFIG,
  READINESS_TIERS,
  stripJsonc,
  parseJsonc,
  normalizeConfig,
  normalizePricing,
  hasPricing,
  normalizeRating,
  experimentIdFor,
  packageName,
  activeTestedPlugins,
  computeActualState,
  projectKey,
  sameDirectory,
  sessionBelongsToProject,
  initialState,
  normalizeState,
  addBlockTokens,
  addBlockTasks,
  needsRotation,
  rotateArm,
  classifyProjectConfig,
  expectedManagedConfig,
  tokenFields,
  sumTokens,
  modelLabel,
  makePromptPreview,
  contentChars,
  contentBytes,
  byteLengthOf,
  promptHashFor,
  estimateTaskCost,
  toolClass,
  aggregateTools,
  timeSwitchDue,
  nextTimeSwitchAt,
  rotationReason,
  createRuntime,
  applyEvent,
  rebuildRuntime,
  finalizedTasks,
  allSessionRows,
  latestFinalizedTask,
  summarizeArm,
  readinessFor,
  buildReport,
  AI_ANALYSIS_PROMPT,
} from "../src/core.mjs"
import { RPC_ID, RPC_METHODS, RPC_DEFINITION } from "../src/rpc-contract.mjs"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, "..")

const CFG = normalizeConfig({ testedPlugins: ["@tarquinen/opencode-dcp@3.2.2"], blockTokens: 1000 })
const EXP = experimentIdFor(CFG)
const CFG2 = normalizeConfig({ testedPlugins: ["pkg@1.0.0"], blockTokens: 100000 })
const EXP2 = experimentIdFor(CFG2)
const MODEL = "opencode-go/deepseek-v4.1-flash"

function run(events, runtime = createRuntime()) {
  for (const ev of events) applyEvent(runtime, ev)
  return runtime
}

function fullSession({
  id = "s1",
  arm = "A",
  experimentId = undefined,
  prompts = [{ t: 1000, text: "почини баг" }],
  steps = [{ t: 1100, input: 100, output: 20, reasoning: 5, cacheRead: 300, cacheWrite: 10, cost: 0, latencyMs: 500 }],
  tools = [{ t: 1150, chars: 1000, ok: true }],
  idleAt = 2000,
  model = MODEL,
  armCheck = "ok",
  armMismatch = undefined,
  activeTested = [],
  profile = undefined,
  promptHash = undefined,
} = {}) {
  const created = { t: 500, type: "session.created", sessionID: id, arm, model, directory: "E:/p", title: "T" }
  if (experimentId !== undefined) created.experimentId = experimentId
  if (profile !== undefined) created.profile = profile
  const obs = {
    t: 510,
    type: "session.observe",
    sessionID: id,
    arm,
    armCheck,
    armMismatch: armMismatch !== undefined ? armMismatch : armCheck === "mismatch",
    activeTested,
  }
  const evs = [created, obs]
  let ti = 0
  prompts.forEach((p, i) => {
    evs.push({
      t: p.t,
      type: "prompt",
      sessionID: id,
      preview: p.text,
      chars: p.text.length,
      ...(experimentId !== undefined ? { experimentId } : {}),
      ...(profile !== undefined ? { profile } : {}),
      ...(p.promptHash || promptHash ? { promptHash: p.promptHash || promptHash } : {}),
    })
    const s = steps[i] || steps[steps.length - 1]
    evs.push({ t: p.t + 100, type: "step", sessionID: id, sub: false, ...s, error: false, model })
    for (const tl of tools) evs.push({ t: p.t + 120, type: "tool", sessionID: id, sub: false, name: "shell", ...tl })
  })
  evs.push({ t: idleAt, type: "session.final", sessionID: id })
  return evs
}

/** n одинаковых задач на плечо arm в эксперименте experimentId. */
function addArm(runtime, { arm, n, experimentId = EXP, baseT = 1000, input = 1000, output = 100, model = MODEL, prefix = arm.toLowerCase() }) {
  for (let i = 0; i < n; i++) {
    const t = baseT + i * 1000
    run(
      fullSession({
        id: `${prefix}${i}`,
        arm,
        experimentId,
        model,
        prompts: [{ t, text: `${arm} ${i}` }],
        steps: [{ input, output, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0, latencyMs: 1000 }],
        tools: [],
        idleAt: t + 500,
      }),
      runtime,
    )
  }
  return runtime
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

test("normalizeConfig: значения по умолчанию и ограничения (0.2.0)", () => {
  const d = normalizeConfig(undefined)
  assert.deepEqual(d, DEFAULT_CONFIG)
  assert.equal(d.testedPlugins.length, 0)
  assert.equal(d.blockTasks, 5)
  assert.equal(d.promptPreviewChars, 0, "превью запросов по умолчанию не хранятся")
  assert.equal(d.paused, false)
  assert.equal(d.enabled, true)

  const c = normalizeConfig({
    testedPlugins: [" a@1 ", "a@1", "", 5, "b"],
    blockTokens: 10,
    blockTasks: 5000,
    promptPreviewChars: 9999,
    startArm: "B",
    enabled: false,
    paused: true,
  })
  assert.deepEqual(c.testedPlugins, ["a@1", "b"])
  assert.equal(c.blockTokens, 1000)
  assert.equal(c.blockTasks, 1000)
  assert.equal(c.promptPreviewChars, 300)
  assert.equal(c.startArm, "B")
  assert.equal(c.enabled, false)
  assert.equal(c.paused, true)

  assert.equal(normalizeConfig({ blockTokens: "abc" }).blockTokens, DEFAULT_CONFIG.blockTokens)
  assert.equal(normalizeConfig({ blockTasks: "abc" }).blockTasks, DEFAULT_CONFIG.blockTasks)
  assert.equal(normalizeConfig({ blockTasks: -5 }).blockTasks, 0)
  assert.equal(normalizeConfig({ promptPreviewChars: 60 }).promptPreviewChars, 60, "явно заданное старое значение сохраняется")
  assert.equal(normalizeConfig({ paused: "yes" }).paused, false)
})

test("normalizeConfig: расписание, профили и тариф стоимости", () => {
  const d = normalizeConfig(undefined)
  assert.equal(d.switchEveryMinutes, 0)
  assert.equal(d.profile, "")
  assert.deepEqual(d.profiles, {})
  assert.deepEqual(d.pricing, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })
  assert.equal(hasPricing(d), false)

  const c = normalizeConfig({
    switchEveryMinutes: 99999,
    profile: "  DCP + 2  ",
    profiles: {
      DCP: ["opencode-dcp@2.0.6", " opencode-dcp@2.0.6 ", "", 5],
      "__proto__": ["x"],
      Bad: "not-an-array",
    },
    pricing: { input: -2, output: 3.5, cacheRead: "bad", cacheWrite: 1e9 },
  })
  assert.equal(c.switchEveryMinutes, 10080)
  assert.equal(normalizeConfig({ switchEveryMinutes: -5 }).switchEveryMinutes, 0)
  assert.equal(normalizeConfig({ switchEveryMinutes: "abc" }).switchEveryMinutes, 0)
  assert.equal(c.profile, "DCP + 2")
  assert.deepEqual(c.profiles, { DCP: ["opencode-dcp@2.0.6"], Bad: [] })
  assert.equal(Object.prototype.hasOwnProperty.call(c.profiles, "__proto__"), false)
  assert.deepEqual(c.pricing, { input: 0, output: 3.5, cacheRead: 0, cacheWrite: 1000000 })
  assert.equal(hasPricing(c), true)
  assert.deepEqual(normalizePricing(null), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })
})

test("normalizeRating: good/bad/1-5 и мусор", () => {
  assert.equal(normalizeRating("good"), "good")
  assert.equal(normalizeRating(" GOOD "), "good")
  assert.equal(normalizeRating("bad"), "bad")
  assert.equal(normalizeRating("плохо"), "bad")
  assert.equal(normalizeRating("5"), 5)
  assert.equal(normalizeRating(3), 3)
  assert.equal(normalizeRating(0), null)
  assert.equal(normalizeRating(6), null)
  assert.equal(normalizeRating("maybe"), null)
  assert.equal(normalizeRating(null), null)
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

test("computeActualState: совпадение/несовпадение фактических плагинов с плечом", () => {
  const cfg = normalizeConfig({ testedPlugins: ["@tarquinen/opencode-dcp@3.2.2", "opencode-dcp@2.0.6"] })
  const dcp = { id: "@tarquinen/opencode-dcp", source: { type: "package", target: "@tarquinen/opencode-dcp", version: "3.2.2" }, state: { status: "active" } }
  const plain = { id: "opencode-dcp", source: { type: "package", target: "opencode-dcp", version: "2.0.6" }, state: { status: "active" } }
  const other = { id: "tts-kit.voice", source: { type: "local", path: "C:/tools/tts" }, state: { status: "active" } }

  const bOk = computeActualState([dcp, plain, other], cfg, "B")
  assert.equal(bOk.known, true)
  assert.equal(bOk.matched, true)
  assert.deepEqual(bOk.expectedTested, ["@tarquinen/opencode-dcp", "opencode-dcp"])
  assert.deepEqual(bOk.missing, [])

  const bMissing = computeActualState([dcp, other], cfg, "B")
  assert.equal(bMissing.matched, false)
  assert.deepEqual(bMissing.missing, ["opencode-dcp"])

  const aBad = computeActualState([dcp, other], cfg, "A")
  assert.equal(aBad.matched, false)
  assert.deepEqual(aBad.unexpected, ["@tarquinen/opencode-dcp"])

  const aOk = computeActualState([other], cfg, "A")
  assert.equal(aOk.matched, true)

  const unknown = computeActualState(null, cfg, "B")
  assert.equal(unknown.known, false)
  assert.equal(unknown.matched, false)
})

test("projectKey: стабильный ключ, не зависит от слэшей и регистра", () => {
  const a = projectKey("C:\\work\\demo-project")
  const b = projectKey("c:/work/demo-project/")
  assert.equal(a, b)
  assert.match(a, /^demo-project-[0-9a-f]{10}$/)
  assert.notEqual(a, projectKey("C:/work/other-project"))
})

test("изоляция проектов: sameDirectory и sessionBelongsToProject отбрасывают чужие сессии", () => {
  assert.equal(sameDirectory("E:\\work\\proj", "e:/work/proj/"), true)
  assert.equal(sameDirectory("E:/work/proj", "E:/work/other"), false)
  assert.equal(sameDirectory("\\\\server\\share\\proj", "//SERVER/share/proj/"), true)
  assert.equal(sameDirectory("/home/u/proj", "/home/u/proj/"), true)
  assert.equal(sameDirectory("/home/u/Proj", "/home/u/proj"), false, "POSIX-пути регистрозависимы")
  assert.equal(sameDirectory("", "E:/work/proj"), false)
  assert.equal(sameDirectory(null, "E:/work/proj"), false)

  const own = { location: { directory: "F:\\Temp\\ab-trial" }, directory: "F:\\Temp\\ab-trial" }
  const foreign = { location: { directory: "E:\\!CODE_CLUB\\2024\\SOVET" }, directory: "E:\\!CODE_CLUB\\2024\\SOVET" }
  assert.equal(sessionBelongsToProject(own, "f:/temp/ab-trial/"), true)
  assert.equal(sessionBelongsToProject(foreign, "F:\\Temp\\ab-trial"), false, "сессия другого проекта не попадает в замер")
  assert.equal(sessionBelongsToProject({ directory: "F:\\Temp\\ab-trial" }, "F:\\Temp\\ab-trial"), true, "fallback на data.directory")
  assert.equal(sessionBelongsToProject({ directory: "E:\\other" }, "F:\\Temp\\ab-trial"), false)
  assert.equal(sessionBelongsToProject({ sessionID: "s1" }, "F:\\Temp\\ab-trial"), true, "без директории событие не отбрасывается")
  assert.equal(sessionBelongsToProject(null, "F:\\Temp\\ab-trial"), false)

  // index.ts обязан фильтровать session.created по проекту до добавления сессии в sessionMeta
  const index = fs.readFileSync(path.join(root, "src", "index.ts"), "utf8")
  const created = index.indexOf('if (type === "session.created")')
  const filter = index.indexOf("if (!sessionBelongsToProject(data, projectDir)) return", created)
  const track = index.indexOf("sessionMeta.set(id, { rootID: id, isRoot: true", created)
  assert.ok(created > 0 && filter > created && track > filter, "фильтр проектной принадлежности стоит до учёта корневой сессии")
  assert.ok(index.indexOf("if (!parent) return") > created, "субагент без известного родителя игнорируется")
})

// ------------------------------------------------------------------ experiments

test("experimentIdFor: отпечаток набора и версий плагинов", () => {
  assert.equal(experimentIdFor(normalizeConfig({ testedPlugins: [] })), null)
  const a = experimentIdFor(normalizeConfig({ testedPlugins: ["@tarquinen/opencode-dcp@3.2.2", "opencode-dcp@2.0.6"] }))
  const b = experimentIdFor(normalizeConfig({ testedPlugins: ["opencode-dcp@2.0.6", "@tarquinen/opencode-dcp@3.2.2"] }))
  assert.match(a, /^exp-[0-9a-f]{8}$/)
  assert.equal(a, b, "порядок плагинов не меняет эксперимент")
  const changedVersion = experimentIdFor(normalizeConfig({ testedPlugins: ["@tarquinen/opencode-dcp@3.2.3", "opencode-dcp@2.0.6"] }))
  assert.notEqual(a, changedVersion, "смена версии плагина = новый эксперимент")
  const fewer = experimentIdFor(normalizeConfig({ testedPlugins: ["opencode-dcp@2.0.6"] }))
  assert.notEqual(a, fewer)
})

// ------------------------------------------------------------------ arms & state

test("плечи: накопление токенов, переключение после порога, сброс счётчиков", () => {
  let state = initialState(CFG, 1)
  assert.equal(state.version, DATA_VERSION)
  assert.equal(state.experimentId, EXP)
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
  assert.equal(r.state.tasksInBlock, 0)
  assert.equal(r.state.blockIndex, 1)
  assert.equal(r.state.switches, 1)
  assert.equal(r.state.lastSwitchAt, 4)
  // второй блок: B -> A, уже по счётчику задач
  let s2 = addBlockTasks(r.state, CFG, 5, 5)
  assert.equal(needsRotation(s2, CFG), true)
  const r2 = rotateArm(s2, CFG, 6)
  assert.equal(r2.switched, true)
  assert.equal(r2.to, "A")
  assert.equal(r2.tasksSpent, 5)
  assert.equal(r2.state.blockIndex, 2)
  assert.equal(r2.state.switches, 2)
  assert.equal(r2.state.tasksInBlock, 0)
})

test("плечи: порог по задачам blockTasks, 0 — выключен; без плагинов переключения нет", () => {
  const cfg = normalizeConfig({ testedPlugins: ["@tarquinen/opencode-dcp@3.2.2"], blockTokens: 100000, blockTasks: 3 })
  let state = initialState(cfg, 1)
  state = addBlockTasks(state, cfg, 2, 2)
  assert.equal(needsRotation(state, cfg), false)
  state = addBlockTasks(state, cfg, 1, 3)
  assert.equal(state.tasksInBlock, 3)
  assert.equal(needsRotation(state, cfg), true)

  const cfgOff = normalizeConfig({ testedPlugins: ["@tarquinen/opencode-dcp@3.2.2"], blockTokens: 100000, blockTasks: 0 })
  const s = addBlockTasks(initialState(cfgOff, 1), cfgOff, 50, 2)
  assert.equal(needsRotation(s, cfgOff), false, "blockTasks=0 отключает порог по задачам")
  assert.equal(needsRotation(addBlockTokens(s, cfgOff, 100000, 3), cfgOff), true, "порог по токенам продолжает работать")

  const no = normalizeConfig({ testedPlugins: [], blockTokens: 1000, blockTasks: 1, startArm: "B" })
  let st = initialState(no, 1)
  assert.equal(st.arm, "A")
  assert.equal(st.experimentId, null)
  st = addBlockTokens(st, no, 999999, 2)
  st = addBlockTasks(st, no, 10, 2)
  assert.equal(st.tokensInBlock, 0)
  assert.equal(st.tasksInBlock, 0)
  assert.equal(needsRotation(st, no), false)
  const rr = rotateArm({ ...st, tokensInBlock: 999999, tasksInBlock: 10 }, no, 3)
  assert.equal(rr.switched, false)
  assert.equal(rr.state.arm, "A")
})

test("плечи: переключение по времени (switchEveryMinutes) на границе новой сессии", () => {
  const cfg = normalizeConfig({
    testedPlugins: ["@tarquinen/opencode-dcp@3.2.2"],
    blockTokens: 1000000000,
    blockTasks: 0,
    switchEveryMinutes: 60,
  })
  const start = 1_000_000
  let state = initialState(cfg, start)
  assert.equal(timeSwitchDue(state, cfg, start + 59 * 60_000), false)
  assert.equal(needsRotation(state, cfg, start + 59 * 60_000), false)
  assert.equal(nextTimeSwitchAt(state, cfg), start + 60 * 60_000)
  assert.equal(timeSwitchDue(state, cfg, start + 60 * 60_000), true)
  assert.equal(rotationReason(state, cfg, start + 60 * 60_000), "time")
  assert.equal(needsRotation(state, cfg, start + 60 * 60_000), true)
  const rot = rotateArm(state, cfg, start + 60 * 60_000)
  assert.equal(rot.switched, true)
  assert.equal(rot.reason, "time")
  assert.equal(rot.state.arm, "B")
  assert.equal(rot.state.lastSwitchAt, start + 60 * 60_000)
  assert.equal(nextTimeSwitchAt(rot.state, cfg), start + 120 * 60_000)
  assert.equal(timeSwitchDue(rot.state, cfg, start + 119 * 60_000), false)
  // без проверяемых плагинов расписание не переключает
  const no = normalizeConfig({ testedPlugins: [], switchEveryMinutes: 1, blockTokens: 1000 })
  const stNo = initialState(no, start)
  assert.equal(timeSwitchDue(stNo, no, start + 3600_000), false)
  assert.equal(needsRotation(stNo, no, start + 3600_000), false)
  assert.equal(nextTimeSwitchAt(stNo, no), null)
})

test("normalizeState: v2 с тем же экспериментом восстанавливается; смена эксперимента/старый формат — сброс", () => {
  let st = initialState(CFG, 10)
  st = addBlockTokens(st, CFG, 700, 20)
  st = addBlockTasks(st, CFG, 2, 25)
  st = { ...st, arm: "B", blockIndex: 3, switches: 3, experimentStartedAt: 15 }
  const restored = normalizeState(JSON.parse(JSON.stringify(st)), CFG, 30)
  assert.equal(restored.arm, "B")
  assert.equal(restored.tokensInBlock, 700)
  assert.equal(restored.tasksInBlock, 2)
  assert.equal(restored.blockIndex, 3)
  assert.equal(restored.switches, 3)
  assert.equal(restored.experimentId, EXP)

  // другой набор плагинов -> новый эксперимент, счётчики и плечо сброшены
  const cfgNew = normalizeConfig({ testedPlugins: ["@tarquinen/opencode-dcp@3.2.3"], blockTokens: 1000, startArm: "A" })
  const reset = normalizeState(JSON.parse(JSON.stringify(st)), cfgNew, 40)
  assert.equal(reset.experimentId, experimentIdFor(cfgNew))
  assert.equal(reset.arm, "A")
  assert.equal(reset.tokensInBlock, 0)
  assert.equal(reset.tasksInBlock, 0)
  assert.equal(reset.blockIndex, 0)
  assert.equal(reset.switches, 0)

  // старый формат version:1 и мусор -> начальное состояние
  assert.equal(normalizeState({ version: 1, arm: "B", tokensInBlock: 500, blockIndex: 2, switches: 2 }, CFG, 10).tokensInBlock, 0)
  assert.equal(normalizeState({ version: 99, arm: "B" }, CFG, 10).arm, "A")
  assert.equal(normalizeState(null, CFG, 10).arm, "A")

  // изменение blockTokens (не плагинов) не начинает новый эксперимент
  const cfgMoreTokens = normalizeConfig({ testedPlugins: CFG.testedPlugins, blockTokens: 5000 })
  const kept = normalizeState(JSON.parse(JSON.stringify(st)), cfgMoreTokens, 50)
  assert.equal(kept.experimentId, EXP)
  assert.equal(kept.tokensInBlock, 700)

  // без тестовых плагинов плечо A и нулевые счётчики
  const cfgNo = normalizeConfig({ testedPlugins: [] })
  const no = normalizeState(JSON.parse(JSON.stringify(st)), cfgNo, 10)
  assert.equal(no.arm, "A")
  assert.equal(no.tokensInBlock, 0)
  assert.equal(no.tasksInBlock, 0)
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
  const evs = fullSession()
  const partial = run(evs.slice(0, 4)) // created, observe, prompt, step — idle ещё не было
  assert.equal(finalizedTasks(partial).length, 0)

  const tasks = finalizedTasks(rt)
  assert.equal(tasks.length, 2)
  assert.equal(tasks[0].promptPreview, "первая задача")
  assert.equal(tasks[0].arm, "A")
  assert.equal(tasks[0].totalTokens, 100 + 20 + 5 + 300 + 10)
  assert.equal(tasks[0].freshTokens, 100 + 20 + 5)
  assert.equal(tasks[0].steps, 1)
  assert.equal(tasks[0].toolCalls, 1)
  assert.equal(tasks[0].toolOutputChars, 1000)
  assert.equal(tasks[0].latencyMs, 3000 - 1000)
  assert.equal(tasks[0].quality, null)
  assert.equal(tasks[1].totalTokens, 200 + 30 + 0 + 400 + 0)
  assert.equal(tasks[1].latencyMs, 5000 - 3000)
  assert.equal(tasks[1].steps, 1)
})

test("свёртка: idle без открытой задачи ничего не ломает; продолжение сессии после idle", () => {
  const rt = createRuntime()
  run(fullSession({ id: "s2", idleAt: 2000 }), rt)
  applyEvent(rt, { t: 2100, type: "session.final", sessionID: "s2" })
  assert.equal(finalizedTasks(rt).length, 1)
  applyEvent(rt, { t: 3000, type: "prompt", sessionID: "s2", preview: "ещё", chars: 4 })
  assert.equal(finalizedTasks(rt).length, 1)
  applyEvent(rt, { t: 3100, type: "step", sessionID: "s2", sub: false, input: 50, output: 10, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0, latencyMs: 100, error: false })
  assert.equal(finalizedTasks(rt).length, 1)
  applyEvent(rt, { t: 4000, type: "session.final", sessionID: "s2" })
  const tasks = finalizedTasks(rt)
  assert.equal(tasks.length, 2)
  assert.equal(tasks[1].totalTokens, 60)
  assert.equal(tasks[1].latencyMs, 1000)
  assert.equal(latestFinalizedTask(rt)?.id, "s2:t2")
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
  assert.equal(t.freshTokens, 110 + 550)
  assert.equal(t.subTokens, 550)
  assert.equal(t.toolErrors, 1)
  const [s] = allSessionRows(rt)
  assert.equal(s.arm, "B")
  assert.equal(s.subSteps, 1)
  assert.equal(s.auxTokens, 42)
  assert.equal(s.totalTokens, 660)
})

test("свёртка: session.observe ставит флаг несовпадения плеча и статус проверки", () => {
  const rt = run([
    { t: 1, type: "session.created", sessionID: "x", arm: "A" },
    { t: 2, type: "session.observe", sessionID: "x", armMismatch: true, activeTested: ["pkg"] },
    { t: 3, type: "session.created", sessionID: "y", arm: "B" },
    { t: 4, type: "session.observe", sessionID: "y", armCheck: "unknown", activeTested: null },
  ])
  const rows = allSessionRows(rt)
  assert.equal(rows[0].armMismatch, true)
  assert.deepEqual(rows[0].activeTested, ["pkg"])
  assert.equal(rows[0].armCheck, "mismatch")
  assert.equal(rows[1].armCheck, "unknown")
})

test("свёртка: session.parallel и experimentId попадают в сессию и задачи", () => {
  const rt = run([
    { t: 1, type: "session.created", sessionID: "p", arm: "A", experimentId: EXP, parallel: true },
    { t: 2, type: "prompt", sessionID: "p", preview: "a", chars: 1, experimentId: EXP },
    { t: 3, type: "step", sessionID: "p", sub: false, input: 10, output: 5, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0, latencyMs: 1, error: false },
    { t: 4, type: "session.final", sessionID: "p" },
    { t: 5, type: "session.created", sessionID: "q", arm: "B", experimentId: EXP },
    { t: 6, type: "session.parallel", sessionID: "q" },
  ])
  const tasks = finalizedTasks(rt)
  assert.equal(tasks[0].experimentId, EXP)
  assert.equal(tasks[0].parallel, true)
  const rows = allSessionRows(rt)
  assert.equal(rows.find((r) => r.sessionID === "q").parallel, true)
  assert.equal(rows.find((r) => r.sessionID === "p").parallel, true)
})

test("свёртка: оценки качества (rate) сохраняются и переживают replay", () => {
  const events = [
    ...fullSession({ id: "s1", experimentId: EXP, idleAt: 2000 }),
    ...fullSession({ id: "s2", arm: "B", experimentId: EXP, prompts: [{ t: 5000, text: "b" }], idleAt: 6000 }),
  ]
  const rt = run(JSON.parse(JSON.stringify(events)))
  applyEvent(rt, { t: 7000, type: "rate", taskID: "s1:t1", rating: "good" })
  applyEvent(rt, { t: 7001, type: "rate", taskID: "s2:t1", rating: "4" })
  applyEvent(rt, { t: 7002, type: "rate", taskID: "missing:t1", rating: "bad" })
  applyEvent(rt, { t: 7003, type: "rate", taskID: "s1:t1", rating: "nonsense" })
  const tasks = finalizedTasks(rt)
  assert.equal(tasks[0].quality, "good")
  assert.equal(tasks[1].quality, 4)

  const withRates = [...events, { t: 7000, type: "rate", taskID: "s1:t1", rating: "good" }, { t: 7001, type: "rate", taskID: "s2:t1", rating: "bad" }]
  const replayed = rebuildRuntime(JSON.parse(JSON.stringify(withRates)))
  const rt2 = finalizedTasks(replayed)
  assert.equal(rt2[0].quality, "good")
  assert.equal(rt2[1].quality, "bad")
})

test("replay: rebuildRuntime из журнала даёт те же задачи", () => {
  const events = [
    ...fullSession({ id: "s1", experimentId: EXP }),
    ...fullSession({ id: "s2", arm: "B", experimentId: EXP, prompts: [{ t: 6000, text: "b" }], idleAt: 7000 }),
  ]
  const direct = run(events)
  const replayed = rebuildRuntime(events.map((e) => JSON.parse(JSON.stringify(e))))
  const a = finalizedTasks(direct)
  const b = finalizedTasks(replayed)
  assert.equal(a.length, b.length)
  assert.equal(a.length, 2)
  assert.deepEqual(
    a.map((t) => [t.id, t.totalTokens, t.arm, t.experimentId]),
    b.map((t) => [t.id, t.totalTokens, t.arm, t.experimentId]),
  )
})

test("вспомогательные функции: preview, contentChars, tokenFields, modelLabel", () => {
  assert.equal(makePromptPreview("  привет   мир \n опять ", 10), "привет мир…")
  assert.equal(makePromptPreview("коротко", 60), "коротко")
  assert.equal(makePromptPreview("текст", 0), "")
  assert.equal(makePromptPreview("секретный запрос"), "", "по умолчанию превью не сохраняется")
  assert.equal(contentChars([{ type: "text", text: "abcd" }, { type: "image", data: "xx" }]) >= 4, true)
  assert.equal(contentChars("abc"), 3)
  assert.deepEqual(tokenFields({ input: 10, output: 5, reasoning: 2, cache: { read: 7, write: 3 } }), { input: 10, output: 5, reasoning: 2, cacheRead: 7, cacheWrite: 3 })
  assert.equal(sumTokens(tokenFields({ input: 10, cache: { read: 5 } })), 15)
  assert.equal(modelLabel({ providerID: "opencode-go", id: "deepseek-v4.1-flash" }), "opencode-go/deepseek-v4.1-flash")
  assert.equal(modelLabel(null), null)
})

// ------------------------------------------------------------------ report

test("готовность данных: уровни 0–2 / 3–9 / 10–29 / 30+", () => {
  assert.equal(READINESS_TIERS.length, 4)
  assert.equal(readinessFor(0, 0).level, "insufficient")
  assert.equal(readinessFor(2, 10).level, "insufficient", "минимум по плечам")
  assert.equal(readinessFor(3, 3).level, "first")
  assert.equal(readinessFor(9, 12).level, "first")
  assert.equal(readinessFor(10, 10).level, "preliminary")
  assert.equal(readinessFor(29, 40).level, "preliminary")
  assert.equal(readinessFor(30, 30).level, "extended")
  assert.equal(readinessFor(30, 30).nextLevelAt, null)
  assert.equal(readinessFor(3, 3).nextLevelAt, 10)
  assert.ok(readinessFor(3, 3).note.includes("не статистическая значимость"))
})

test("отчёт: пустой ран -> предупреждения, готовность insufficient и запрос для ИИ", () => {
  const cfg = normalizeConfig({ testedPlugins: [] })
  const state = initialState(cfg, 1)
  const { markdown, summary } = buildReport({ config: cfg, state, runtime: createRuntime(), generatedAt: 1734800000000, projectDir: "E:/p", version: VERSION, toggle: { status: "no-tested-plugins" } })
  assert.ok(markdown.includes("AB Lab"))
  assert.ok(markdown.includes("Запрос для ИИ-анализа"))
  assert.ok(markdown.includes(AI_ANALYSIS_PROMPT.split("\n")[0]))
  assert.ok(summary.warnings.some((w) => w.includes("Тестовые плагины не заданы")))
  assert.ok(summary.warnings.some((w) => w.includes("Мало данных")))
  assert.equal(summary.verdict, "недостаточно данных для вывода")
  assert.equal(summary.readiness.level, "insufficient")
  assert.equal(summary.tasksIncluded, 0)
  assert.equal(summary.dataVersion, DATA_VERSION)
  assert.equal(summary.rpcVersion, RPC_VERSION)
})

test("отчёт: 3 задачи A и 3 задачи B -> первые наблюдения, разница считается, чужие модели ловятся", () => {
  const state = { ...initialState(CFG, 1), arm: "B", tokensInBlock: 500, tasksInBlock: 0 }
  const rt = createRuntime()
  addArm(rt, { arm: "A", n: 3, experimentId: EXP, baseT: 1000 })
  addArm(rt, { arm: "B", n: 3, experimentId: EXP, baseT: 5000, input: 500, output: 50, prefix: "b" })
  const { markdown, summary } = buildReport({ config: CFG, state, runtime: rt, generatedAt: 1734800000000, projectDir: "E:/p", version: VERSION, toggle: { status: "unchanged" } })
  assert.equal(summary.arms.A.tasks, 3)
  assert.equal(summary.arms.B.tasks, 3)
  assert.equal(summary.arms.A.avgTokensPerTask, 1100)
  assert.equal(summary.arms.A.avgFreshPerTask, 1100)
  assert.equal(summary.arms.B.avgTokensPerTask, 550)
  assert.equal(summary.arms.B.avgFreshPerTask, 550)
  assert.equal(summary.delta.avgTokensPerTask, "-50,0%")
  assert.equal(summary.delta.avgFreshPerTask, "-50,0%")
  assert.equal(summary.warnings.some((w) => w.includes("Мало данных")), false)
  assert.equal(summary.readiness.level, "first")
  assert.ok(summary.verdict.includes("достаточно"))
  assert.ok(markdown.includes("| Задач / сессий | 3 / 3 | 3 / 3 |"))
  assert.ok(markdown.includes("| Доля попаданий в кэш, % | 0,0% | 0,0% | 0,0 п.п. |"))
  assert.ok(markdown.includes("A 0"))
  assert.ok(markdown.includes("B 0"))
  assert.ok(markdown.includes("Свежие токены (input+output+reasoning) на задачу"))
  // качество не оценено — есть явное предупреждение
  assert.ok(summary.warnings.some((w) => w.includes("Качество выполнения задач не оценено")))
  assert.equal(summary.quality.A.rated, 0)

  // разные модели: задача B на другой модели не попадает в основную сводку, но видна в разбивке по моделям
  run(
    fullSession({
      id: "b9",
      arm: "B",
      experimentId: EXP,
      model: "other/model",
      prompts: [{ t: 90000, text: "b9" }],
      steps: [{ input: 10, output: 1, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0, latencyMs: 100 }],
      tools: [],
      idleAt: 91000,
    }),
    rt,
  )
  const r2 = buildReport({ config: CFG, state, runtime: rt, generatedAt: 2, projectDir: "E:/p", version: VERSION })
  assert.ok(r2.summary.warnings.some((w) => w.includes("разные модели")))
  assert.equal(r2.summary.arms.A.tasks, 3, "основная сводка — только по сопоставимым моделям")
  assert.equal(r2.summary.arms.B.tasks, 3, "задача на other/model не входит в основную сводку B")
  assert.equal(r2.summary.models.length, 2)
  const other = r2.summary.models.find((m) => m.model === "other/model")
  assert.equal(other.tasksA, 0)
  assert.equal(other.tasksB, 1)
  assert.equal(other.deltaTokensPerTask, "—")
  assert.ok(r2.markdown.includes("По моделям"))
  assert.ok(r2.markdown.includes("other/model"))
  assert.equal(r2.summary.tasksTotalInExperiment, 7)
  assert.ok(r2.markdown.includes("вне сводки из-за несопоставимых моделей 1"), "задача вне сводки не теряется в шапке отчёта")
})

test("отчёт: только плечо A до первых задач B — основная сводка пуста, но задачи видны по моделям", () => {
  const state = { ...initialState(CFG, 1), arm: "A", tokensInBlock: 1100, tasksInBlock: 1 }
  const rt = createRuntime()
  addArm(rt, { arm: "A", n: 1, experimentId: EXP, baseT: 1000 })
  const { markdown, summary } = buildReport({ config: CFG, state, runtime: rt, generatedAt: 1, projectDir: "E:/p", version: VERSION, toggle: { status: "unchanged", arm: "A" } })
  assert.equal(summary.tasksTotalInExperiment, 1)
  assert.equal(summary.arms.A.tasks, 0, "основная сводка — только по моделям, представленным в обоих плечах")
  assert.equal(summary.arms.B.tasks, 0)
  assert.equal(summary.models.length, 1)
  assert.equal(summary.models[0].tasksA, 1)
  assert.equal(summary.models[0].tasksB, 0)
  assert.equal(summary.models[0].deltaTokensPerTask, "—", "без задач в B разница B−A не считается")
  assert.equal(summary.delta.avgTokensPerTask, "—", "в observe-only/одном плече дельта — прочерк, а не −100%")
  assert.equal(summary.delta.avgFreshPerTask, "—")
  assert.ok(!Object.values(summary.delta).some((v) => String(v).includes("100,0%")), "нет ложной экономии −100% при пустом плече B")
  assert.ok(summary.warnings.some((w) => w.includes("Наборы моделей в плечах различаются")))
  assert.ok(markdown.includes("1 задач (в сравнении 0, исключено 0, вне сводки из-за несопоставимых моделей 1)"))
  // при пустом B в таблице отчёта тоже прочерки вместо −100%
  const tableRow = markdown.split("\n").find((l) => l.startsWith("| Токенов на задачу"))
  assert.ok(tableRow && tableRow.endsWith("| — |"), "в markdown-таблице дельта — прочерк: " + tableRow)
})

test("отчёт: несовпадение плеча, неизвестная проверка и параллельные сессии исключаются из сравнения", () => {
  const rt = createRuntime()
  addArm(rt, { arm: "A", n: 3, experimentId: EXP2, baseT: 1000 })
  addArm(rt, { arm: "B", n: 3, experimentId: EXP2, baseT: 10000, input: 500, output: 50, prefix: "b" })
  // A-задача с несовпадением плеча (промпт с символом |)
  run(
    fullSession({
      id: "bad",
      arm: "A",
      experimentId: EXP2,
      prompts: [{ t: 20000, text: "a | b" }],
      tools: [],
      idleAt: 21000,
    }),
    rt,
  )
  run([{ t: 20500, type: "session.observe", sessionID: "bad", armMismatch: true, activeTested: ["pkg"] }], rt)
  // B-задача, где не удалось проверить плагины
  run(
    fullSession({
      id: "unk",
      arm: "B",
      experimentId: EXP2,
      armCheck: "unknown",
      activeTested: null,
      prompts: [{ t: 22000, text: "unknown" }],
      tools: [],
      idleAt: 23000,
    }),
    rt,
  )
  // параллельная B-сессия
  run(
    fullSession({
      id: "par",
      arm: "B",
      experimentId: EXP2,
      prompts: [{ t: 24000, text: "parallel" }],
      tools: [],
      idleAt: 25000,
    }),
    rt,
  )
  run([{ t: 24500, type: "session.parallel", sessionID: "par" }], rt)
  // задача другого эксперимента
  run(
    fullSession({
      id: "old",
      arm: "A",
      experimentId: "exp-oldone",
      prompts: [{ t: 26000, text: "old exp" }],
      tools: [],
      idleAt: 27000,
    }),
    rt,
  )

  const { markdown, summary } = buildReport({ config: CFG2, state: initialState(CFG2, 1), runtime: rt, generatedAt: 1, projectDir: "E:/p", version: VERSION })
  assert.equal(summary.arms.A.tasks, 3, "только чистые A-задачи")
  assert.equal(summary.arms.B.tasks, 3, "только чистые B-задачи")
  assert.equal(summary.tasksExcluded.mismatch, 1)
  assert.equal(summary.tasksExcluded.unknown, 1)
  assert.equal(summary.tasksExcluded.parallel, 1)
  assert.equal(summary.tasksExcluded.otherExperiment, 1)
  assert.equal(summary.tasksTotalInExperiment, 9)
  assert.equal(summary.tasksIncluded, 6)
  assert.ok(summary.warnings.some((w) => w.includes("Несовпадение плеча")))
  assert.ok(summary.warnings.some((w) => w.includes("Не удалось проверить")))
  assert.ok(summary.warnings.some((w) => w.includes("Параллельные")))
  assert.ok(summary.warnings.some((w) => w.includes("других экспериментов")))
  assert.ok(markdown.includes("a \\| b"), "таблица задач экранирует | и показывает недостоверные задачи с пометкой")
  assert.ok(markdown.includes("⚠плечо"))
  assert.ok(markdown.includes("∥парал."))
  assert.ok(summary.verdict.includes("достаточно"))

  // прямой вызов summarizeArm не изменился
  const all = finalizedTasks(rt).filter((t) => t.experimentId === EXP2)
  const armA = summarizeArm(all, allSessionRows(rt), "A")
  assert.equal(armA.tasks, 4)
})

test("отчёт: оценки качества good/bad/1-5 попадают в сводку", () => {
  const rt = createRuntime()
  addArm(rt, { arm: "A", n: 3, experimentId: EXP, baseT: 1000 })
  addArm(rt, { arm: "B", n: 3, experimentId: EXP, baseT: 10000, input: 500, output: 50, prefix: "b" })
  run([{ t: 30000, type: "rate", taskID: "a0:t1", rating: "good" }], rt)
  run([{ t: 30001, type: "rate", taskID: "a1:t1", rating: "5" }], rt)
  run([{ t: 30002, type: "rate", taskID: "b0:t1", rating: "bad" }], rt)
  run([{ t: 30003, type: "rate", taskID: "b1:t1", rating: "good" }], rt)
  const { markdown, summary } = buildReport({ config: CFG, state: initialState(CFG, 1), runtime: rt, generatedAt: 1, projectDir: "E:/p", version: VERSION })
  assert.equal(summary.arms.A.rated, 2)
  assert.equal(summary.arms.A.good, 1)
  assert.equal(summary.arms.A.bad, 0)
  assert.equal(summary.arms.A.avgQuality, (5 + 0) / 1)
  assert.equal(summary.arms.B.rated, 2)
  assert.equal(summary.arms.B.good, 1)
  assert.equal(summary.arms.B.bad, 1)
  assert.equal(summary.quality.A.good, 1)
  assert.equal(summary.quality.B.bad, 1)
  assert.equal(summary.warnings.some((w) => w.includes("Качество выполнения задач не оценено")), false)
  assert.ok(markdown.includes("| Оценено задач (good / bad) | 2 (1 / 0) | 2 (1 / 1) |"))
  assert.ok(markdown.includes("| Средняя оценка (1–5) | 5,00 | — | — |"))
})

test("отчёт: пауза отражается в предупреждениях и шапке", () => {
  const cfg = normalizeConfig({ ...CFG, paused: true })
  const { markdown, summary } = buildReport({ config: cfg, state: initialState(cfg, 1), runtime: createRuntime(), generatedAt: 1, projectDir: "E:/p", version: VERSION })
  assert.ok(summary.warnings.some((w) => w.includes("приостановлены")))
  assert.ok(markdown.includes("Измерения: **пауза**"))
})

test("инструменты: разбивка read/write/shell, байты и время", () => {
  assert.equal(toolClass("read"), "read")
  assert.equal(toolClass("read_file"), "read")
  assert.equal(toolClass("grep"), "read")
  assert.equal(toolClass("write"), "write")
  assert.equal(toolClass("apply_patch"), "write")
  assert.equal(toolClass("bash"), "shell")
  assert.equal(toolClass("task"), "other")
  assert.equal(contentBytes("привет"), 12, "UTF-8 байты, не символы")
  assert.equal(contentChars("привет"), 6)
  assert.equal(byteLengthOf({ a: "б" }), Buffer.byteLength(JSON.stringify({ a: "б" }), "utf8"))
  assert.equal(promptHashFor("abc").length, 12)
  assert.equal(promptHashFor("abc"), promptHashFor("abc"))
  assert.notEqual(promptHashFor("abc"), promptHashFor("abcd"))
  assert.equal(promptHashFor("  "), null)

  const rt = createRuntime()
  run(
    [
      { t: 500, type: "session.created", sessionID: "s", arm: "A", model: MODEL, directory: "E:/p" },
      { t: 600, type: "prompt", sessionID: "s", promptHash: "h1", chars: 3 },
      { t: 700, type: "tool", sessionID: "s", name: "read", chars: 100, bytes: 120, inputBytes: 10, durationMs: 50, ok: true },
      { t: 710, type: "tool", sessionID: "s", name: "read", chars: 50, bytes: 70, inputBytes: 0, durationMs: 25, ok: false },
      { t: 720, type: "tool", sessionID: "s", name: "write", chars: 0, bytes: 0, inputBytes: 400, durationMs: 30, ok: true },
      { t: 730, type: "tool", sessionID: "s", name: "bash", chars: 200, bytes: 260, inputBytes: 20, durationMs: 100, ok: true },
      { t: 800, type: "session.final", sessionID: "s" },
    ],
    rt,
  )
  const task = finalizedTasks(rt)[0]
  assert.equal(task.toolCalls, 4)
  assert.equal(task.tools.read.calls, 2)
  assert.equal(task.tools.read.errors, 1)
  assert.equal(task.tools.read.outputBytes, 190)
  assert.equal(task.tools.read.durationMs, 75)
  assert.equal(task.tools.write.inputBytes, 400)
  assert.equal(task.tools.bash.outputBytes, 260)
  const agg = aggregateTools([task])
  assert.equal(agg.classes.read.calls, 2)
  assert.equal(agg.classes.write.calls, 1)
  assert.equal(agg.classes.shell.calls, 1)
  assert.equal(agg.classes.shell.durationMs, 100)
  const sum = summarizeArm([task], [], "A")
  assert.equal(sum.tools.classes.read.outputBytes, 190)
  assert.equal(sum.tools.byName.read.calls, 2)
  const obsCfg = normalizeConfig({ testedPlugins: [] })
  const report = buildReport({ config: obsCfg, state: initialState(obsCfg, 1), runtime: rt, generatedAt: 1, projectDir: "E:/p", version: VERSION })
  assert.equal(report.summary.arms.A.tasks, 1)
  assert.ok(report.markdown.includes("## 4. Инструменты (read / write / shell)"))
  assert.ok(report.markdown.includes("| Чтение (read/grep/glob/list) | 2 | 1 | 190 | 10 | 0,1 |"))
  assert.ok(report.markdown.includes("| Запись (write/edit/patch) | 1 | 0 | 0 | 400 | 0,0 |"))
  assert.ok(report.markdown.includes("| Shell (bash/shell/exec) | 1 | 0 | 260 | 20 | 0,1 |"))
  assert.equal(report.summary.arms.A.tools.classes.write.inputBytes, 400)
})

test("стоимость: оценка по тарифу отдельно от cost провайдера", () => {
  const pricing = { input: 2, output: 10, cacheRead: 0.5, cacheWrite: 1 }
  const baseCfg = normalizeConfig({ testedPlugins: [] })
  const cfg = normalizeConfig({ ...baseCfg, pricing })
  const step = { input: 1_000_000, output: 100_000, reasoning: 0, cacheRead: 200_000, cacheWrite: 0, cost: 0, latencyMs: 1000 }
  const rt = createRuntime()
  run(
    fullSession({ id: "a1", arm: "A", prompts: [{ t: 1000, text: "a" }], steps: [step], tools: [], idleAt: 2000 }),
    rt,
  )
  run([{ t: 3000, type: "rate", taskID: "a1:t1", rating: "good" }], rt)
  const task = finalizedTasks(rt)[0]
  assert.equal(estimateTaskCost(task, pricing), 3.1)
  assert.equal(estimateTaskCost(task, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }), 0)
  const { markdown, summary } = buildReport({ config: cfg, state: initialState(cfg, 1), runtime: rt, generatedAt: 1, projectDir: "E:/p", version: VERSION })
  assert.equal(summary.arms.A.tasks, 1)
  assert.equal(summary.pricingConfigured, true)
  assert.equal(summary.arms.A.totalCost, 0, "фактический cost провайдера не подменяется оценкой")
  assert.equal(summary.arms.A.totalEstimatedCost, 3.1)
  assert.equal(summary.arms.A.avgEstimatedCost, 3.1)
  assert.equal(summary.arms.A.good, 1)
  assert.equal(summary.arms.A.estimatedCostPerGoodTask, 3.1)
  assert.ok(markdown.includes("Стоимость провайдера (cost), сумма"))
  assert.ok(markdown.includes("| Оценка по тарифу, сумма | $3.1000 |"))
  assert.ok(markdown.includes("| Оценка по тарифу на успешную задачу (good) | $3.1000 |"))
  // без тарифа оценка отключена и в отчёт не выводится
  const noPrice = buildReport({ config: baseCfg, state: initialState(baseCfg, 1), runtime: rt, generatedAt: 1, projectDir: "E:/p", version: VERSION })
  assert.equal(noPrice.summary.pricingConfigured, false)
  assert.equal(noPrice.markdown.includes("| Оценка по тарифу, сумма |"), false)
  assert.ok(noPrice.markdown.includes("Стоимость провайдера (cost), сумма"))
})

test("профили и парные задачи: история не теряется при смене эксперимента", () => {
  const rt = createRuntime()
  const hash = promptHashFor("одинаковая задача")
  const stepA = { input: 1000, output: 100, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0, latencyMs: 1000 }
  const stepB = { input: 500, output: 50, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0, latencyMs: 900 }
  run(fullSession({ id: "a1", arm: "A", experimentId: EXP2, profile: "DCP", promptHash: hash, prompts: [{ t: 1000, text: "одинаковая задача" }], steps: [stepA], tools: [], idleAt: 2000 }), rt)
  run(fullSession({ id: "b1", arm: "B", experimentId: EXP2, profile: "DCP", promptHash: hash, prompts: [{ t: 3000, text: "одинаковая задача" }], steps: [stepB], tools: [], idleAt: 4000 }), rt)
  run(fullSession({ id: "a2", arm: "A", experimentId: "exp-two", profile: "DCP+2", prompts: [{ t: 5000, text: "другая" }], steps: [stepA], tools: [], idleAt: 6000 }), rt)
  const cfg = normalizeConfig({ testedPlugins: ["pkg@1.0.0"], blockTokens: 1000, profile: "DCP" })
  assert.equal(experimentIdFor(cfg), EXP2)
  const { markdown, summary } = buildReport({ config: cfg, state: initialState(cfg, 1), runtime: rt, generatedAt: 1, projectDir: "E:/p", version: VERSION })
  assert.equal(summary.arms.A.tasks, 1)
  assert.equal(summary.arms.B.tasks, 1)
  assert.equal(summary.paired.pairs, 1)
  assert.equal(summary.paired.avgDeltaTokens, -550)
  assert.equal(summary.profiles.length, 2)
  const dcp = summary.profiles.find((p) => p.label === "DCP")
  const dcp2 = summary.profiles.find((p) => p.label === "DCP+2")
  assert.equal(dcp.tasksA, 1)
  assert.equal(dcp.tasksB, 1)
  assert.equal(dcp2.tasksA, 1)
  assert.equal(dcp2.tasksB, 0)
  assert.ok(markdown.includes("## 6. Парные задачи и профили"))
  assert.ok(markdown.includes("Парных задач (одинаковый SHA-1 хеш промпта и модель): 1"))
  assert.ok(markdown.includes("DCP+2"))
  assert.ok(markdown.includes("профиль `DCP`"))
})

// ------------------------------------------------------------------ RPC contract / package / privacy guard

test("RPC-контракт: id, версия, методы и схемы", () => {
  assert.equal(RPC_ID, "u-ab-lab")
  assert.equal(RPC_DEFINITION.id, RPC_ID)
  assert.equal(RPC_VERSION, 1)
  assert.deepEqual(Object.keys(RPC_DEFINITION.methods).sort(), [...RPC_METHODS].sort())
  for (const name of RPC_METHODS) {
    const m = RPC_DEFINITION.methods[name]
    assert.equal(m.input.type, "object", `${name}.input`)
    assert.equal(m.output.type, "object", `${name}.output`)
  }
  const save = RPC_DEFINITION.methods.saveConfig.input
  assert.equal(save.additionalProperties, false)
  for (const key of ["testedPlugins", "blockTokens", "blockTasks", "switchEveryMinutes", "paused", "enabled", "promptPreviewChars", "profile", "pricing"]) {
    assert.ok(save.properties[key], `saveConfig.${key}`)
  }
  assert.deepEqual(save.properties.pricing.properties.input.type, "number")
  assert.equal(save.properties.pricing.additionalProperties, false)
  assert.deepEqual(save.properties.startArm.enum, ["A", "B"])
  assert.deepEqual(RPC_DEFINITION.methods.pause.input.required, ["paused"])
  assert.deepEqual(RPC_DEFINITION.methods.rate.input.required, ["rating"])
  assert.deepEqual(RPC_DEFINITION.methods.rate.input.properties.rating.enum, ["good", "bad", "1", "2", "3", "4", "5"])
  const sw = RPC_DEFINITION.methods.switchArm.input
  assert.equal(sw.additionalProperties, false)
  assert.deepEqual(sw.properties.arm.enum, ["A", "B"])
  assert.deepEqual(RPC_DEFINITION.events, {})
})

test("GUI-манифест и локали: версия, capability server-rpc, одинаковые ключи en/ru", () => {
  const toml = fs.readFileSync(path.join(root, "gui", "plugin.toml"), "utf8")
  assert.match(toml, /^id = "ab-lab"/m)
  assert.match(toml, /^contract = "1\.22"/m)
  assert.match(toml, /^entry = "init\.js"/m)
  assert.equal((/^version = "([^"]+)"/m.exec(toml) || [])[1], VERSION)
  const caps = /^capabilities = \[(.*)\]\s*$/m.exec(toml)
  assert.ok(caps, "capabilities объявлены")
  assert.deepEqual([...caps[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]), ["server-rpc"], "GUI-части нужен только server-rpc")

  const en = JSON.parse(fs.readFileSync(path.join(root, "gui", "locales", "en.json"), "utf8"))
  const ru = JSON.parse(fs.readFileSync(path.join(root, "gui", "locales", "ru.json"), "utf8"))
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ru).sort(), "ключи локалей совпадают")
  for (const [k, v] of Object.entries(en)) {
    assert.equal(typeof v, "string")
    assert.ok(v.length > 0, `en: ${k} не пуст`)
    assert.ok(ru[k] && ru[k].length > 0, `ru: ${k} не пуст`)
  }

  const gui = fs.readFileSync(path.join(root, "gui", "init.js"), "utf8")
  const literalKeys = new Set([...gui.matchAll(/I18n\.T\("([^"]+)"/g)].map((m) => m[1]))
  for (const k of literalKeys) assert.ok(en[k], `gui/init.js использует ключ ${k}, но его нет в en.json`)
  for (const m of gui.matchAll(/"((?:notice|error)\.[a-zA-Z]+)"/g)) assert.ok(en[m[1]], `ключ ${m[1]} отсутствует в en.json`)
  assert.ok(gui.includes("RPC_ID = \"u-ab-lab\""))
  // padding prop is `pad`; unknown keys (like `p`) are ignored by the host, so cards lose padding and content sticks to edges
  assert.equal(/(?:^|[{,\s])p\s*:\s*\d/.test(gui), false, "в ui.* используется pad, а не p")
  assert.ok(gui.includes("pad: 10"), "pad у карточек")
  assert.ok(gui.includes("pad: 12"), "pad у корня панели")
  assert.ok(gui.includes("pad: 8"), "pad у вложенных плашек")
  assert.equal(gui.includes("AB Lab 0.2.x"), false, "в футере загрузки нет устаревшей версии 0.2.x")
  assert.ok(gui.includes("hdr.filter(Boolean)"), "в header row не передаются null-дети")
  assert.ok(gui.includes("status-info-bg"), "плашка observe-only имеет видимый фон")
  for (const c of ["settings", "diag", "quick", "rating", "top"]) assert.ok(gui.includes(`feedback("${c}")`), `feedback рядом с действием ${c}`)
  // two direct arm buttons: compact A / B in the panel header row next to the tabs + full A / B in Diagnostics
  for (const k of ["ab-lab:arm-a", "ab-lab:arm-b", "ab-lab:diag-a", "ab-lab:diag-b", "action.armA", "action.armB", "notice.armA", "notice.armB", "field.startArmHint", "switchToArm(", "armButtons(", "const topArms", "...topArms"]) {
    assert.ok(gui.includes(k), `GUI: кнопки плеч (${k})`)
  }
  assert.equal(gui.includes("action.switchArm"), false, "старая кнопка-переключатель A↔B убрана")
  assert.equal(gui.includes("forceSwitch("), false, "старый обработчик-переключатель убран")
  assert.equal(gui.includes("armSwitchRow("), false, "старая строка кнопок в карточке убрана")
  assert.ok(gui.includes('rpc("switchArm", { arm:'), "GUI передаёт выбранное плечо в switchArm")
  assert.ok(gui.includes("rootKids.push(...feedback(\"top\"))"), "уведомление о переключении из шапки видно на любой вкладке")
  // panel is split into tabs for quick orientation: Overview / Result / Settings
  for (const t of ["tab.overview", "tab.result", "tab.settings"]) assert.ok(gui.includes(`I18n.T("${t}")`), `вкладка ${t}`)
  assert.ok(gui.includes('ui.tabs({'), "вкладки панели")
  assert.ok(gui.includes("state.tab"), "состояние активной вкладки")
  assert.equal(gui.includes("renderControls("), false, "отдельная длинная карточка Controls убрана с обзора")
  assert.ok(gui.includes("statCol("), "быстрые ключевые цифры в обзоре")
  assert.ok(gui.includes("armValue("), "пустое плечо показывается как —, а не 0")
  for (const s of ["minutesEditor", "profileEditor", "priceEditor", "overview.parallelWarning", "res.metricEstimatedCost", "res.profilesTitle"]) {
    assert.ok(gui.includes(s), `GUI поддерживает ${s}`)
  }
})

test("защита: в исходниках плагина нет сети, запуска процессов и eval; зависимости и файлы пакета корректны", () => {
  const files = ["src/index.ts", "src/core.mjs", "src/fs-store.mjs", "src/rpc-contract.mjs", "src/rpc.ts", "gui/init.js", "scripts/sync-version.mjs"]
  const bad = [
    /fetch\s*\(/,
    /XMLHttpRequest/,
    /WebSocket/,
    /node:http/,
    /node:https/,
    /node:net\b/,
    /node:dgram/,
    /child_process/,
    /Bun\.spawn/,
    /Bun\.\$/,
    /execSync/,
    /(^|[^.\w])spawn\s*\(/,
    /\beval\s*\(/,
    /new Function\s*\(/,
  ]
  for (const rel of files) {
    const src = fs.readFileSync(path.join(root, rel), "utf8")
    for (const re of bad) assert.equal(re.test(src), false, `${rel} содержит запрещённый вызов ${re}`)
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"))
  assert.deepEqual(Object.keys(pkg.dependencies), ["@opencode/plugin"])
  assert.equal(pkg.scripts.postinstall, undefined)
  assert.equal(pkg.scripts.install, undefined)
  assert.equal(pkg.scripts.prepare, undefined)
  assert.equal(pkg.scripts.prepublishOnly, "npm test")
  assert.ok(pkg.scripts.test.includes("sync-version.mjs --check"))
  assert.equal(pkg.version, VERSION)
  assert.deepEqual(pkg.exports, {
    ".": "./src/index.ts",
    "./gui-experimental": "./gui/plugin.toml",
    "./rpc": "./src/rpc.ts",
  })
  for (const entry of ["src", "gui", "examples", "LICENSE", "CREDITS.md", "CONTRIBUTING.md", "README.md", "CHANGELOG.md", "scripts/sync-version.mjs"]) {
    assert.ok(pkg.files.includes(entry), `files включает ${entry}`)
  }
  assert.equal(fs.existsSync(path.join(root, "gui", "init.js")), true)
  assert.equal(fs.existsSync(path.join(root, "gui", "plugin.toml")), true)
})
