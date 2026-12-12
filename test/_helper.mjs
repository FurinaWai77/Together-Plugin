/**
 * 套件公共件：路径、断言器、框架全局桩
 *
 * 用法（**必须**先 `import "./env.mjs"`，再 import 插件代码）：
 *   import "./env.mjs"
 *   import { createChecker, must } from "./_helper.mjs"
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

/** 插件根目录（test/ 的上一层） */
export const pluginRoot = path.resolve(import.meta.dirname, "..")
export const testRoot = path.join(pluginRoot, "test")

/**
 * 本机 bot 根（`<bot根>` 里有 `plugins/miao-plugin`）
 *
 * 独立 checkout（不在 `<bot根>/plugins/` 下）开发时靠 `COMPASS_BOT_ROOT` 指定；
 * 未指定时由插件推导目录，缺少外部资源时只跳过相应断言。
 * 必须在 import 插件代码**之前**写进环境变量——`components/constants.js` 求值时就会读。
 */
export const botRootEnv = String(process.env.COMPASS_BOT_ROOT ?? "").trim()
if (botRootEnv) process.env.COMPASS_BOT_ROOT = botRootEnv

/** 临时产物一律落这里，不碰 data/ 与 config/ */
export const tmpRoot = path.join(testRoot, ".test-tmp")

/** 每次跑给一个干净的子目录，跑完不删（出问题好翻现场） */
export function tmpDir(name) {
  const dir = path.join(tmpRoot, `${name}-${Date.now()}-${process.pid}`)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export const posix = p => String(p).replace(/\\/g, "/")

/** 读仓库里的文本文件（套件与模板都用它，路径写错立刻炸） */
export const readText = rel => fs.readFileSync(path.join(pluginRoot, rel), "utf8")

/** 插件代码的绝对 URL（动态 import 用，绕开 Windows 盘符问题） */
export const pluginUrl = rel => pathToFileURL(path.join(pluginRoot, rel)).href

/** 断言：不成立就抛，消息里带期望与实际 */
export function must(cond, msg) {
  if (!cond) throw new Error(msg)
}

/** 深比较（只用于配置对象这种纯 JSON 结构） */
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/**
 * 断言器
 *
 * 失败即抛 `__CHECK_FAILED__` 中断本套件：后面的用例在前提已经不成立时继续跑，
 * 只会刷出一堆连带失败，看不出真正坏在哪。
 */
export function createChecker(title = "") {
  let passed = 0
  let failed = 0
  let skipped = 0
  const lines = []
  const pending = []

  const record = (name, err, skipReason) => {
    if (skipReason) {
      skipped++
      lines.push(`  ⏭ ${name}（${skipReason}）`)
      return
    }
    if (!err) {
      passed++
      lines.push(`  ✅ ${name}`)
      return
    }
    failed++
    lines.push(`  ❌ ${name}\n     ${err?.message ?? err}`)
    console.log(lines.join("\n"))
    console.error(`\n❌ ${title}失败：${name}\n${err?.message ?? err}`)
    process.exitCode = 1
  }

  const reasonOf = skip => {
    if (!skip) return ""
    let reason = skip
    if (typeof skip === "function") {
      try {
        reason = skip()
      } catch {
        return ""
      }
    }
    return reason ? String(reason) : ""
  }

  return {
    get passed() {
      return passed
    },
    get skipped() {
      return skipped
    },
    check(name, fn, skip) {
      const reason = reasonOf(skip)
      if (reason) {
        record(name, null, reason)
        return undefined
      }
      let out
      try {
        out = fn()
      } catch (err) {
        record(name, err)
        throw new Error("__CHECK_FAILED__")
      }
      if (out && typeof out.then === "function") {
        const p = out.then(
          () => record(name),
          err => record(name, err),
        )
        pending.push(p)
        return p
      }
      record(name)
      return undefined
    },
    markSkip(name, reason) {
      record(name, null, reason || "条件不成立")
    },
    async finish() {
      if (pending.length) await Promise.all(pending)
      console.log(lines.join("\n"))
      const tail = `${passed ? `通过 ${passed} 项断言` : "没有通过任何断言"}${skipped ? `，跳过 ${skipped} 项（没验到）` : ""}${failed ? `，失败 ${failed} 项` : ""}`
      console.log(`\n${failed ? "❌" : skipped && !passed ? "⏭" : "✅"} ${title}：${tail}`)
      if (failed) process.exitCode = 1
    },
  }
}

/** 整套跳过：印这一行，run.mjs 据此把它算「没跑」而不是「通过」 */
export function skip(reason) {
  console.log(`⏭ 套件跳过：${reason}`)
  process.exit(0)
}

/**
 * 装框架全局桩
 *
 * 必须在 import 插件代码**之前**调用：`components/base.js` 在模块求值时就抓
 * `globalThis.plugin` 当基类，晚了就抓不到。
 *
 * 返回的 `sent` 收集所有发出去的消息；`sent.renderCalls` 记录每次渲染请求。
 */
export function installFrameworkStubs({ replyResult = null } = {}) {
  const sent = []
  sent.renderCalls = []

  /** 图片段的替身：能看出「发的是不是图」就够了，不需要真图片 */
  const image = file => ({ type: "image", file: String(file ?? "") })
  const at = qq => ({ type: "at", qq: String(qq ?? "") })

  class PluginStub {
    constructor(opts = {}) {
      this.name = opts.name ?? "stub"
      this.dsc = opts.dsc ?? ""
      this.event = opts.event ?? "message"
      this.priority = opts.priority ?? 5000
      this.rule = opts.rule ?? []
      this.task = opts.task ?? { name: "", fnc: "", cron: "" }
    }

    reply(msg) {
      sent.push(msg)
      return replyResult ?? { message_id: sent.length }
    }

    conKey(isGroup) {
      return `${this.name}.${this.self_id ?? this.e?.self_id ?? ""}.${isGroup ? this.e?.group_id : this.e?.user_id}`
    }
  }

  globalThis.plugin = PluginStub
  globalThis.segment = { image, at }
  globalThis.logger = {
    info: () => {},
    warn: () => {},
    error: () => {},
    mark: () => {},
    debug: () => {},
  }

  return sent
}

/** 造一个假的 e（事件） */
export function makeEvent({ groupId = "100000001", userId = "200000002", isGroup = true, msg = "", selfId = "300000003" } = {}) {
  return {
    isGroup,
    group_id: isGroup ? groupId : undefined,
    user_id: userId,
    self_id: selfId,
    msg,
    sender: { card: "群名片", nickname: "昵称" },
    member: { is_owner: false, is_admin: false },
    reply: () => {},
    runtime: null,
  }
}
