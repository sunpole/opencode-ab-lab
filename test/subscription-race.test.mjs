import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { registerHooks } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
import { projectKey } from "../src/core.mjs"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

// Mock @opencode/plugin: import src/index.ts without installing the OpenCode SDK.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@opencode/plugin") return { url: "mock://plugin", shortCircuit: true }
    if (specifier === "@opencode/plugin/rpc") return { url: "mock://rpc", shortCircuit: true }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url === "mock://plugin") return { format: "module", shortCircuit: true, source: "export const Plugin = { define: (plugin) => plugin };" }
    if (url === "mock://rpc") return { format: "module", shortCircuit: true, source: "export const Rpc = { define: (definition) => definition };" }
    return nextLoad(url, context)
  },
})
let plugin
try {
  ;({ default: plugin } = await import(pathToFileURL(path.join(root, "src", "index.ts")).href))
} finally {
  hooks.deregister()
}

function createEventBus() {
  const queue = []
  let waiter = null
  let subscribed = false
  let closed = false
  let calls = 0

  function push(ev) {
    if (!subscribed || closed) return false
    if (waiter) {
      const w = waiter
      waiter = null
      w.resolve({ done: false, value: ev })
    } else {
      queue.push(ev)
    }
    return true
  }

  function subscribe(options = {}) {
    calls++
    subscribed = true
    const signal = options.signal
    if (signal) {
      const abort = () => {
        closed = true
        if (waiter) {
          const w = waiter
          waiter = null
          w.resolve({ done: true, value: undefined })
        }
      }
      if (signal.aborted) abort()
      else signal.addEventListener("abort", abort, { once: true })
    }
    return {
      [Symbol.asyncIterator]() {
        return this
      },
      next() {
        if (closed) return Promise.resolve({ done: true, value: undefined })
        if (queue.length) return Promise.resolve({ done: false, value: queue.shift() })
        return new Promise((resolve) => {
          waiter = { resolve }
        })
      },
      return() {
        closed = true
        return Promise.resolve({ done: true, value: undefined })
      },
    }
  }

  return {
    subscribe,
    emit: push,
    calls: () => calls,
  }
}

function createContext(projectDir, stateDir, bus, extra = {}) {
  return {
    location: { directory: projectDir },
    options: { stateDir },
    plugin: { list: async () => [] },
    tool: {
      hook: async (name, callback) => {
        extra.toolHooks = extra.toolHooks || {}
        extra.toolHooks[name] = callback
        return { dispose: async () => {} }
      },
    },
    event: { subscribe: (options) => bus.subscribe(options) },
    rpc: {
      register: async (_def, handlers) => {
        extra.handlers = handlers
        return { dispose: async () => {} }
      },
    },
    command: {
      transform: async (cb) => {
        const commands = []
        cb({ add: (cmd) => commands.push(cmd) })
        return { dispose: () => {} }
      },
    },
    session: { synthetic: async () => {} },
  }
}

async function waitForEvent(dataDir, predicate, timeoutMs = 1500) {
  const file = path.join(dataDir, "events.jsonl")
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const events = (await fs.readFile(file, "utf8"))
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
      if (predicate(events)) return events
    } catch {
      /* file may not exist yet */
    }
    await sleep(20)
  }
  const events = (await fs.readFile(file, "utf8"))
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
  return events
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test("CASE-0027: подписка на события стартует до первых await setup и первая сессия не теряется", async (t) => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "ab-lab-subscription-race-"))
  t.after(() => fs.rm(temp, { recursive: true, force: true }))
  const projectDir = path.join(temp, "project")
  const stateDir = path.join(temp, "state")
  await fs.mkdir(path.join(projectDir, ".opencode"), { recursive: true })

  const bus = createEventBus()
  const ctx = createContext(projectDir, stateDir, bus)
  const setupPromise = plugin.setup(ctx)

  // The subscription must be registered synchronously, before setup hits its first await.
  assert.equal(bus.calls(), 1, "event.subscribe should be called before the first await in setup")

  // Emit the first session immediately, while setup is still initializing.
  const t0 = Date.now()
  assert.equal(
    bus.emit({
      type: "session.created",
      created: t0,
      data: {
        sessionID: "ses-first-root",
        parentID: null,
        location: { directory: projectDir },
        title: "first root",
        agent: "build",
        model: { providerID: "opencode-go", id: "deepseek-v4.1-flash" },
      },
    }),
    true,
  )
  bus.emit({
    type: "session.created",
    created: t0 + 1,
    data: { sessionID: "ses-foreign", parentID: null, location: { directory: path.join(temp, "other-project") } },
  })
  bus.emit({
    type: "session.inbox.enqueued",
    created: t0 + 2,
    data: { sessionID: "ses-first-root", item: { type: "user", payload: { text: "Проверка гонки подписки" } } },
  })
  bus.emit({
    type: "session.step.started",
    created: t0 + 3,
    data: {
      sessionID: "ses-first-root",
      assistantMessageID: "msg-1",
      started: t0 + 3,
      model: { providerID: "opencode-go", id: "deepseek-v4.1-flash" },
      agent: "build",
    },
  })
  bus.emit({
    type: "session.step.ended",
    created: t0 + 4,
    data: {
      sessionID: "ses-first-root",
      assistantMessageID: "msg-1",
      tokens: { input: 100, output: 20 },
      cost: 0.001,
      finish: "stop",
    },
  })
  bus.emit({ type: "session.execution.succeeded", created: t0 + 5, data: { sessionID: "ses-first-root" } })

  const cleanup = await setupPromise
  t.after(() => cleanup())

  const dataDir = path.join(stateDir, "projects", projectKey(projectDir))
  const events = (await fs.readFile(path.join(dataDir, "events.jsonl"), "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
  const types = events.map((ev) => ev.type)
  assert.ok(types.includes("session.created"), "session.created is recorded")
  assert.ok(types.includes("prompt"), "prompt is recorded")
  assert.ok(types.includes("step"), "step is recorded")
  assert.ok(types.includes("session.final"), "session.final is recorded")
  const created = events.find((ev) => ev.type === "session.created")
  assert.equal(created.sessionID, "ses-first-root")
  assert.equal(events.some((ev) => ev.sessionID === "ses-foreign"), false, "foreign project session is ignored")
  const tasks = (await fs.readFile(path.join(dataDir, "tasks.jsonl"), "utf8")).trim().split("\n").filter(Boolean)
  assert.equal(tasks.length, 1, "the first root session is recorded as a task")

  // The subscription stays active after setup: the next root session is also captured.
  bus.emit({
    type: "session.created",
    created: t0 + 10,
    data: { sessionID: "ses-second-root", parentID: null, location: { directory: projectDir } },
  })
  let secondSeen = false
  for (let i = 0; i < 50; i++) {
    const raw = await fs.readFile(path.join(dataDir, "events.jsonl"), "utf8")
    if (raw.includes("ses-second-root")) {
      secondSeen = true
      break
    }
    await sleep(20)
  }
  assert.equal(secondSeen, true, "events after setup are still processed")
})

test("0.4.0: расписание, профиль, парный хеш, инструменты и живое предупреждение о параллельной сессии", async (t) => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "ab-lab-features-"))
  t.after(() => fs.rm(temp, { recursive: true, force: true }))
  const projectDir = path.join(temp, "project")
  const stateDir = path.join(temp, "state")
  await fs.mkdir(path.join(projectDir, ".opencode"), { recursive: true })
  await fs.writeFile(
    path.join(projectDir, ".opencode", "ab-lab.jsonc"),
    JSON.stringify({ testedPlugins: ["opencode-dcp@2.0.6"], blockTokens: 1000000, blockTasks: 0, startArm: "A" }),
    "utf8",
  )
  const bus = createEventBus()
  const extra = {}
  const ctx = createContext(projectDir, stateDir, bus, extra)
  const cleanup = await plugin.setup(ctx)
  t.after(() => cleanup())
  assert.ok(extra.handlers && typeof extra.handlers.status === "function", "RPC handlers registered")

  const saved = await extra.handlers.saveConfig({
    profile: "DCP",
    switchEveryMinutes: 60,
    pricing: { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 0 },
  })
  assert.equal(saved.config.profile, "DCP")
  assert.equal(saved.config.switchEveryMinutes, 60)
  assert.deepEqual(saved.config.pricing, { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 0 })
  assert.deepEqual(saved.config.profiles, { DCP: ["opencode-dcp@2.0.6"] }, "профиль сохранил набор плагинов")
  assert.equal(saved.schedule.everyMinutes, 60)
  assert.equal(saved.parallel.warning, false)

  const dataDir = path.join(stateDir, "projects", projectKey(projectDir))
  const t0 = Date.now()
  bus.emit({
    type: "session.created",
    created: t0,
    data: { sessionID: "root-1", parentID: null, location: { directory: projectDir }, title: "root 1", model: { providerID: "opencode-go", id: "deepseek-v4.1-flash" } },
  })
  bus.emit({
    type: "session.inbox.enqueued",
    created: t0 + 1,
    data: { sessionID: "root-1", item: { type: "user", payload: { text: "Секретный текст задачи" } } },
  })
  bus.emit({
    type: "session.tool.input.started",
    created: t0 + 10,
    data: { sessionID: "root-1", id: "tool-1", name: "read" },
  })
  extra.toolHooks["execute.before"]({ sessionID: "root-1", id: "tool-1", tool: "read", input: { path: "README.md" } })
  bus.emit({
    type: "session.tool.success",
    created: t0 + 90,
    data: { sessionID: "root-1", id: "tool-1", content: [{ type: "text", text: "привет" }] },
  })
  let events = await waitForEvent(dataDir, (list) => list.some((ev) => ev.type === "tool"))
  const prompt = events.find((ev) => ev.type === "prompt")
  assert.ok(prompt.promptHash && prompt.promptHash.length === 12, "promptHash записан")
  assert.equal(prompt.preview, "", "текст промпта по умолчанию не сохранён")
  assert.equal(events.some((ev) => JSON.stringify(ev).includes("Секретный текст задачи")), false, "сырой текст промпта не попал в журнал")
  const tool = events.find((ev) => ev.type === "tool")
  assert.equal(tool.name, "read")
  assert.equal(tool.chars, 6)
  assert.equal(tool.bytes, 12)
  assert.equal(tool.inputBytes, Buffer.byteLength(JSON.stringify({ path: "README.md" }), "utf8"), "inputBytes рассчитан хуком execute.before")
  assert.equal(tool.durationMs, 80)

  // Вторая корневая сессия при активной первой — живое предупреждение в статусе RPC.
  bus.emit({
    type: "session.created",
    created: t0 + 100,
    data: { sessionID: "root-2", parentID: null, location: { directory: projectDir }, title: "root 2" },
  })
  events = await waitForEvent(dataDir, (list) => list.some((ev) => ev.sessionID === "root-2"))
  const st = await extra.handlers.status()
  assert.equal(st.parallel.warning, true, "параллельная сессия видна в статусе сразу")
  assert.equal(st.parallel.activeRoots, 2)
  assert.equal(st.parallel.parallelActive, 2)

  // Переключение по времени на границе новой корневой сессии: +61 минута.
  bus.emit({
    type: "session.created",
    created: t0 + 61 * 60_000,
    data: { sessionID: "root-3", parentID: null, location: { directory: projectDir }, title: "root 3" },
  })
  events = await waitForEvent(dataDir, (list) => list.some((ev) => ev.type === "arm.switch"))
  const sw = events.find((ev) => ev.type === "arm.switch")
  assert.equal(sw.reason, "time")
  assert.equal(sw.from, "A")
  assert.equal(sw.to, "B")
  const st2 = await extra.handlers.status()
  assert.equal(st2.arm, "B")
  assert.ok(st2.schedule.nextSwitchAt > t0 + 61 * 60_000)
  assert.ok(st2.diagnostics && st2.diagnostics.eventsInMemory > 0)

  // 0.4.1: две кнопки A/B — switchArm({ arm }) включает выбранное плечо, повтор текущего — без переключения.
  const readEvents = () => waitForEvent(dataDir, () => true)
  const beforeManual = (await readEvents()).filter((ev) => ev.type === "arm.switch").length
  const same = await extra.handlers.switchArm({ arm: "B" })
  assert.equal(same.arm, "B")
  assert.equal(same.switched, false, "плечо уже B — блок не закрывается")
  assert.equal((await readEvents()).filter((ev) => ev.type === "arm.switch").length, beforeManual, "лишнее событие переключения не записано")
  const toA = await extra.handlers.switchArm({ arm: "A" })
  assert.equal(toA.arm, "A")
  assert.equal(toA.switched, true)
  const lastManual = (await readEvents()).filter((ev) => ev.type === "arm.switch").at(-1)
  assert.equal(lastManual.from, "B")
  assert.equal(lastManual.to, "A")
  assert.equal(lastManual.reason, "manual")
  assert.equal(lastManual.forced, true)
  await assert.rejects(() => extra.handlers.switchArm({ arm: "C" }), /Плечо должно быть A или B/)
  const toggled = await extra.handlers.switchArm({})
  assert.equal(toggled.arm, "B")
  assert.equal(toggled.switched, true)
  const toAAgain = await extra.handlers.switchArm({ arm: "A" })
  assert.equal(toAAgain.arm, "A")
})
