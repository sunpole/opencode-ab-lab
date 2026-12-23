// Безопасная запись файлов AB Lab: временный файл + rename, резервная .bak и проверка чтением.
// Используется серверным плагином для состояния и конфигов; сети и внешних зависимостей нет.
import * as fs from "node:fs/promises"
import * as path from "node:path"

function uniqueTmp(file) {
  return `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

async function safeUnlink(fsi, file) {
  try {
    await fsi.unlink(file)
  } catch {
    /* файла уже нет или удалить не удалось — не маскируем основную ошибку */
  }
}

export async function readText(file, fsImpl = fs) {
  try {
    return await fsImpl.readFile(file, "utf8")
  } catch (e) {
    if (e && e.code === "ENOENT") return null
    throw e
  }
}

async function writeBackupBestEffort(fsi, file, previous) {
  const bak = `${file}.bak`
  const bakTmp = uniqueTmp(bak)
  try {
    await fsi.writeFile(bakTmp, previous, "utf8")
    try {
      await fsi.rename(bakTmp, bak)
      return
    } catch {
      /* rename .bak не удался — пробуем прямую запись копии */
    }
    await fsi.writeFile(bak, previous, "utf8")
  } catch {
    /* резервная копия — best effort; основная запись всё равно проверится чтением */
  } finally {
    await safeUnlink(fsi, bakTmp)
  }
}

/**
 * Запись через временный файл и rename. Если rename не удался (например, файл занят
 * другим процессом на Windows), перед прямой записью сохраняем предыдущее содержимое
 * в `<file>.bak` и после записи проверяем результат чтением.
 */
export async function writeAtomic(file, text, options = {}) {
  const fsi = options.fs || fs
  const tmp = uniqueTmp(file)
  try {
    await fsi.writeFile(tmp, text, "utf8")
    try {
      await fsi.rename(tmp, file)
      return
    } catch {
      /* запасной сценарий ниже */
    }
    if (options.backup !== false) {
      let prev = null
      try {
        prev = await fsi.readFile(file, "utf8")
      } catch {
        prev = null
      }
      if (prev != null && prev !== text) await writeBackupBestEffort(fsi, file, prev)
    }
    await fsi.writeFile(file, text, "utf8")
    const check = await fsi.readFile(file, "utf8")
    if (check !== text) throw new Error(`проверка записи не прошла: ${file}`)
  } finally {
    await safeUnlink(fsi, tmp)
  }
}

/** Атомарная запись с резервной копией предыдущей версии (.bak) и проверкой чтением после записи. */
export async function writeFileWithBackup(file, text, options = {}) {
  const fsi = options.fs || fs
  await fsi.mkdir(path.dirname(file), { recursive: true })
  let prev = null
  try {
    prev = await readText(file, fsi)
  } catch {
    prev = null
  }
  if (prev != null && prev !== text) await writeAtomic(`${file}.bak`, prev, { fs: fsi, backup: false }).catch(() => {})
  await writeAtomic(file, text, { fs: fsi })
  const check = await readText(file, fsi)
  if (check !== text) throw new Error(`проверка записи не прошла: ${file}`)
}

/**
 * Чтение JSON с восстановлением из `<file>.bak`, если основной файл повреждён.
 * Возвращает { value, source: "main" | "bak" | "none", error }.
 */
export async function readJsonFileWithBackup(file, options = {}) {
  const fsi = options.fs || fs
  const parse = (text) => {
    try {
      return { ok: true, value: JSON.parse(text) }
    } catch (error) {
      return { ok: false, error }
    }
  }
  let mainRaw = null
  let mainError = null
  try {
    mainRaw = await readText(file, fsi)
  } catch (e) {
    mainError = e
  }
  if (mainRaw != null) {
    const main = parse(mainRaw)
    if (main.ok) return { value: main.value, source: "main", error: null }
    const bakRaw = await readText(`${file}.bak`, fsi).catch(() => null)
    if (bakRaw != null) {
      const bak = parse(bakRaw)
      if (bak.ok) return { value: bak.value, source: "bak", error: main.error }
    }
    return { value: null, source: "none", error: main.error }
  }
  if (mainError) throw mainError
  const bakRaw = await readText(`${file}.bak`, fsi).catch(() => null)
  if (bakRaw != null) {
    const bak = parse(bakRaw)
    if (bak.ok) return { value: bak.value, source: "bak", error: null }
  }
  return { value: null, source: "none", error: null }
}

export const EVENT_LOG_MAX_BYTES = 20 * 1024 * 1024

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/** Файлы журнала событий в порядке воспроизведения: архивы events-<ms>.jsonl, затем текущий events.jsonl. */
export async function listEventLogs(file, options = {}) {
  const fsi = options.fs || fs
  const dir = path.dirname(file)
  const current = path.basename(file)
  const base = current.replace(/\.jsonl$/i, "")
  const archiveRe = new RegExp(`^${escapeRegExp(base)}-(\\d+)\\.jsonl$`, "i")
  let names = []
  try {
    names = await fsi.readdir(dir)
  } catch (e) {
    if (e && e.code === "ENOENT") return []
    throw e
  }
  const archives = names
    .map((name) => {
      const m = archiveRe.exec(name)
      return m ? { name, stamp: Number(m[1]) } : null
    })
    .filter(Boolean)
    .sort((a, b) => a.stamp - b.stamp || a.name.localeCompare(b.name))
    .map((x) => path.join(dir, x.name))
  const out = archives
  if (names.includes(current)) out.push(file)
  return out
}

/** Читает текущий журнал и архивы (старые -> новые); битые строки пропускаются. */
export async function readEventLogs(file, options = {}) {
  const fsi = options.fs || fs
  const files = await listEventLogs(file, options)
  const events = []
  let bytes = 0
  for (const one of files) {
    const raw = await readText(one, fsi)
    if (!raw) continue
    bytes += Buffer.byteLength(raw, "utf8")
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue
      try {
        events.push(JSON.parse(line))
      } catch {
        /* повреждённая строка пропускается */
      }
    }
  }
  return { events, bytes, files, archived: Math.max(0, files.length - 1) }
}

/** Переносит текущий events.jsonl в архив с меткой времени; старые архивы не удаляются. */
export async function rotateEventLog(file, options = {}) {
  const fsi = options.fs || fs
  const dir = path.dirname(file)
  const current = path.basename(file)
  const base = current.replace(/\.jsonl$/i, "")
  let stamp = options.stamp !== undefined ? Number(options.stamp) : Date.now()
  for (let i = 0; i < 100; i++) {
    const target = path.join(dir, `${base}-${stamp + i}.jsonl`)
    let exists = false
    try {
      await (fsi.stat || fs.stat)(target)
      exists = true
    } catch {
      exists = false
    }
    if (exists) continue
    await fsi.rename(file, target)
    return target
  }
  throw new Error(`не удалось подобрать имя архива для ${file}`)
}
