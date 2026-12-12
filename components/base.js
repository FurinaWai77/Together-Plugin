/** 各 app 的公共基类：统一错误处理与群/用户信息读取 */
import { log } from "./logger.js"

/** 命令参数不合法时抛它，`safe()` 会把它当提示原样回给用户（不进 error 日志） */
export class ValidationError extends Error {
  constructor(message) {
    super(message)
    this.name = "ValidationError"
  }
}

/**
 * 框架在加载插件前把 `plugin` 挂到全局（`lib/plugins/loader.js` 顶部两行）；测试里由 `test/_helper.mjs` 先装桩。
 *
 * 拿不到时直接抛一句人话：不拦的话这里会报 `Class extends value undefined`，
 * 完全看不出是「没在框架里加载」还是「桩没装」。
 */
const PluginBase = globalThis.plugin
if (typeof PluginBase !== "function") {
  throw new Error("[Compass] 找不到框架的 plugin 基类：本插件要在云崽里加载，跑套件要先 import test/_helper.mjs 装桩")
}

export class AppBase extends PluginBase {
  /** 群号（私聊返回空串） */
  get groupId() {
    return this.e?.isGroup ? String(this.e.group_id ?? "") : ""
  }

  /** 发消息的人 */
  get userId() {
    return String(this.e?.user_id ?? "")
  }

  /** 群昵称 → 名片 → QQ，取第一个非空的 */
  get nickname() {
    const sender = this.e?.sender ?? {}
    return String(sender.card || sender.nickname || this.userId || "")
  }

  /**
   * 这条消息是不是发给别人的
   *
   * 群里的 `@某个别的 bot  /上限与刷新` 在框架 `dealText()`（配置 `bot["/→#"]`）里
   * 会把开头的 `/` 换成 `#`，`e.msg` 于是变成 `#上限与刷新` —— 与本插件自己的命令一字不差，
   * 于是本插件抢先应答了发给别人的消息（路线查询 bot 的用法正是「@它 + `/命令`」）。
   *
   * 框架在 `lib/plugins/loader.js` 的 `dealEvent()` 里把「@了别人」记在 `e.at`、
   * 把「@了本 bot」记在 `e.atBot`，这里据此判断：@ 的不是本 bot 就整条放行，
   * 让消息继续交给被 @ 的那个插件。
   */
  get forOther() {
    const e = this.e
    if (!e || e.atBot) return false
    const at = Array.isArray(e.at) ? e.at.filter(Boolean).join(",") : e.at
    const target = String(at ?? "").trim()
    if (!target) return false
    return target !== String(e.self_id ?? "")
  }

  /**
   * 包一层错误处理
   *
   * 业务错误（ValidationError）只回一句话，不打堆栈；
   * 其余异常记 error 日志并回固定提示，避免群里刷屏。
   */
  async safe(fn) {
    /** 发给别的 bot / 别人的消息一律不接（见 `forOther`），返回 false 让框架继续派发 */
    if (this.forOther) return false
    try {
      return await fn()
    } catch (err) {
      if (err instanceof ValidationError) {
        log("debug", `[Compass] ${err.message}`)
        return this.reply(err.message)
      }
      log("error", `[Compass] ${err?.stack ?? err}`)
      return this.reply("这次没处理成功，请稍后再试。如果一直这样，请告诉机器人主人。")
    }
  }
}
