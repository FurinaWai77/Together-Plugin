/**
 * JSON 文件读写底座：原子写 + 群级锁 + 坏文件重建
 *
 * 设计文档 §5.4 的四条在这里落地：
 *   1. 群级锁：同一群的读改写串行，等待上限 10s
 *   2. 原子写：同目录 `*.tmp` → fsync → rename
 *   3. 读容错：解析失败改名 `*.broken-<时间戳>` 用空结构重建
 *   4. 不写插件目录之外（测试用环境变量改落点时由 testPathsAllowed() 放行）
 */
import fs from "node:fs"
import path from "node:path"
import { LIMITS } from "./constants.js"
import { log } from "./logger.js"

/** 群级锁：key → 链尾 Promise */
const chains = new Map()

/**
 * 串行执行同一 key 的任务
 *
 * 超时不抛错而是让调用方自己决定：拿到 `{ok:false}` 说明没抢到锁。
 * 直接 reject 会让上层忘写 catch 就变成未处理拒绝。
 *
 * 超时**不释放锁**：抢到的那个任务还在跑，后来者继续排队才是对的。
 * `task-failed` 与 `lock-timeout` 分开报，上层才能给出不同的话（一个是「稍后再试」，一个是真出错）。
 */
export function withLock(key, task, { waitMs = LIMITS.lockWaitMs } = {}) {
  const previous = chains.get(key) ?? Promise.resolve()
  let release
  const gate = new Promise(resolve => (release = resolve))

  /** 队尾：后来者等它，它自己等 gate（当前任务做完才放行） */
  const tail = previous.then(() => gate)
  chains.set(key, tail)

  const settled = previous.then(task).then(
    value => ({ ok: true, value }),
    err => ({ ok: false, reason: "task-failed", error: err }),
  )

  /** 无论成败都要放行队尾，否则这个 key 的锁会永久卡住 */
  const cleanup = settled.then(result => {
    release()
    if (chains.get(key) === tail) chains.delete(key)
    return result
  })

  /** 任务正常结束就把计时器清掉，别让每次调用都留一个 10s 的定时器 */
  let timer
  const timeout = new Promise(resolve => {
    timer = setTimeout(() => resolve({ ok: false, reason: "lock-timeout" }), waitMs)
    timer.unref?.()
  })

  return Promise.race([cleanup, timeout]).finally(() => clearTimeout(timer))
}

/** 原子写：临时文件 → fsync → rename；失败清理临时文件 */
export function writeJsonAtomic(file, value) {
  const dir = path.dirname(file)
  fs.mkdirSync(dir, { recursive: true })
  const tmp = path.join(dir, `${path.basename(file)}.${process.pid}.tmp`)
  const text = JSON.stringify(value, null, 2)
  let fd
  try {
    fd = fs.openSync(tmp, "w")
    fs.writeFileSync(fd, text, "utf8")
    fs.fsyncSync(fd)
    fs.closeSync(fd)
    fd = undefined
    fs.renameSync(tmp, file)
    return true
  } catch (err) {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd)
      } catch {}
    }
    try {
      fs.rmSync(tmp, { force: true })
    } catch {}
    log("error", `[Compass] 写文件失败（${file}）：${String(err?.message ?? err)}`)
    return false
  }
}

/** 坏文件改名留存，返回改名后的路径（没改成返回空串） */
function quarantine(file) {
  const target = `${file}.broken-${Date.now()}`
  try {
    fs.renameSync(file, target)
    return target
  } catch {
    return ""
  }
}

/**
 * 读 JSON，坏了就重建
 *
 * @param file 绝对路径
 * @param makeEmpty 返回空结构（坏文件与不存在都走它）
 * @param shape 可选的形状校验（返回 false 视为不认识，按坏文件处理）
 * @param options.throwOnReadError 读取或隔离失败时中止，避免把空档写回已有文件
 */
export function readJsonSafe(file, makeEmpty, shape = null, { throwOnReadError = false } = {}) {
  let raw
  try {
    raw = fs.readFileSync(file, "utf8")
  } catch (err) {
    if (err?.code === "ENOENT") return makeEmpty()
    log("error", `[Compass] 读文件失败（${file}）：${String(err?.message ?? err)}`)
    if (throwOnReadError) throw err
    return makeEmpty()
  }
  try {
    const parsed = JSON.parse(raw)
    if (shape && !shape(parsed)) throw new Error("结构不认识")
    return parsed
  } catch (err) {
    const moved = quarantine(file)
    if (!moved && throwOnReadError) {
      log("error", `[Compass] 数据文件损坏且无法改名留存，已停止读写：${file}`)
      throw err
    }
    log(
      "error",
      `[Compass] 数据文件损坏，已重建：${file}${moved ? `（原文件改名为 ${path.basename(moved)}）` : ""}：${String(err?.message ?? err)}`,
    )
    return makeEmpty()
  }
}
