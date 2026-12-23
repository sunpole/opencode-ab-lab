import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { writeAtomic, writeFileWithBackup, readJsonFileWithBackup, listEventLogs, readEventLogs, rotateEventLog } from "../src/fs-store.mjs"

async function tempDir(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ab-lab-fs-store-"))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  return dir
}

function fakeFs(overrides = {}) {
  return {
    readFile: (...args) => fs.readFile(...args),
    writeFile: (...args) => fs.writeFile(...args),
    rename: (...args) => fs.rename(...args),
    unlink: (...args) => fs.unlink(...args),
    mkdir: (...args) => fs.mkdir(...args),
    ...overrides,
  }
}

test("fs-store: writeFileWithBackup хранит .bak и читает состояние из .bak при повреждении основного JSON", async (t) => {
  const dir = await tempDir(t)
  const file = path.join(dir, "state.json")
  await writeFileWithBackup(file, JSON.stringify({ version: 2, arm: "A", tokensInBlock: 100 }))
  assert.deepEqual(JSON.parse(await fs.readFile(file, "utf8")), { version: 2, arm: "A", tokensInBlock: 100 })
  await writeFileWithBackup(file, JSON.stringify({ version: 2, arm: "B", tokensInBlock: 250 }))
  assert.deepEqual(JSON.parse(await fs.readFile(file, "utf8")), { version: 2, arm: "B", tokensInBlock: 250 })
  assert.deepEqual(JSON.parse(await fs.readFile(`${file}.bak`, "utf8")), { version: 2, arm: "A", tokensInBlock: 100 })

  const ok = await readJsonFileWithBackup(file)
  assert.equal(ok.source, "main")
  assert.equal(ok.value.arm, "B")

  // Имитация аварийного завершения: основной файл обрезан, резервная копия цела.
  await fs.writeFile(file, '{"version":2,"arm":"B","tok', "utf8")
  const recovered = await readJsonFileWithBackup(file)
  assert.equal(recovered.source, "bak")
  assert.deepEqual(recovered.value, { version: 2, arm: "A", tokensInBlock: 100 })
})

test("fs-store: при отказе rename запасная запись сохраняет .bak и проверяет чтением", async (t) => {
  const dir = await tempDir(t)
  const file = path.join(dir, "state.json")
  await fs.writeFile(file, '{"old":true}', "utf8")
  let renameFailed = false
  const failing = fakeFs({
    async rename(from, to) {
      if (to === file) {
        renameFailed = true
        const err = new Error("EPERM: rename target busy")
        err.code = "EPERM"
        throw err
      }
      return fs.rename(from, to)
    },
  })
  await writeAtomic(file, '{"new":true}', { fs: failing })
  assert.equal(renameFailed, true)
  assert.equal(await fs.readFile(file, "utf8"), '{"new":true}')
  assert.equal(await fs.readFile(`${file}.bak`, "utf8"), '{"old":true}')
  const leftovers = (await fs.readdir(dir)).filter((name) => name.includes(".tmp-"))
  assert.deepEqual(leftovers, [])
})

test("fs-store: сбой посреди запасной записи оставляет .bak для восстановления", async (t) => {
  const dir = await tempDir(t)
  const file = path.join(dir, "state.json")
  await fs.writeFile(file, '{"version":2,"arm":"A","switches":1}', "utf8")
  const crashing = fakeFs({
    async rename() {
      const err = new Error("EPERM: rename target busy")
      err.code = "EPERM"
      throw err
    },
    async writeFile(target, text, enc) {
      if (target === file) {
        // Процесс падает посреди прямой записи: файл уже обрезан/частично записан.
        await fs.writeFile(file, String(text).slice(0, 8), "utf8")
        throw new Error("simulated crash during direct write")
      }
      return fs.writeFile(target, text, enc)
    },
  })
  await assert.rejects(() => writeAtomic(file, '{"version":2,"arm":"B","switches":2}', { fs: crashing }), /simulated crash/)
  assert.equal(await fs.readFile(file, "utf8"), '{"versio')
  assert.equal(await fs.readFile(`${file}.bak`, "utf8"), '{"version":2,"arm":"A","switches":1}')
  const recovered = await readJsonFileWithBackup(file)
  assert.equal(recovered.source, "bak")
  assert.deepEqual(recovered.value, { version: 2, arm: "A", switches: 1 })
})

test("fs-store: readJsonFileWithBackup сообщает об ошибке, если и основной файл, и .bak повреждены", async (t) => {
  const dir = await tempDir(t)
  const file = path.join(dir, "state.json")
  await fs.writeFile(file, "{broken", "utf8")
  await fs.writeFile(`${file}.bak`, "{also-broken", "utf8")
  const result = await readJsonFileWithBackup(file)
  assert.equal(result.value, null)
  assert.equal(result.source, "none")
  assert.ok(result.error)
})

test("fs-store: журнал событий читается из архивов и текущего файла, архивы не удаляются", async (t) => {
  const dir = await tempDir(t)
  const file = path.join(dir, "events.jsonl")
  await fs.writeFile(file, '{"t":1,"type":"a"}\n{"t":2,"type":"b"}\n', "utf8")
  const archive = await rotateEventLog(file, { stamp: 1000 })
  assert.equal(path.basename(archive), "events-1000.jsonl")
  assert.equal(await fs.stat(file).then(() => true).catch(() => false), false, "после ротации текущий файл создаётся заново")
  await fs.writeFile(file, '{"t":3,"type":"c"}\n{bad json}\n{"t":4,"type":"d"}\n', "utf8")
  const files = await listEventLogs(file)
  assert.deepEqual(files.map((x) => path.basename(x)), ["events-1000.jsonl", "events.jsonl"])
  const info = await readEventLogs(file)
  assert.deepEqual(info.events.map((e) => e.t), [1, 2, 3, 4], "порядок: архив -> текущий, битая строка пропущена")
  assert.equal(info.archived, 1)
  assert.ok(info.bytes > 0)
  assert.ok(await fs.stat(archive), "архив остался на диске")
  // повторная ротация с тем же stamp не перезаписывает архив
  const archive2 = await rotateEventLog(file, { stamp: 1000 })
  assert.equal(path.basename(archive2), "events-1001.jsonl")
})
