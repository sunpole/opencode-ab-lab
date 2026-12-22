import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { writeAtomic, writeFileWithBackup, readJsonFileWithBackup } from "../src/fs-store.mjs"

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
