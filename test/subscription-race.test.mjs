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

function createContext(projectDir, stateDir, bus) {
  return {
    location: { directory: projectDir },
    options: { stateDir },
    plugin: { list: async () => [] },
    event: { subscribe: (options) => bus.subscribe(options) },
    rpc: { register: async () => ({ dispose: async () => {} }) },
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
