/**
 * `#组队` —— 联机模块入口
 *
 * 这里只做三件事：判模块开关、抽正则参数、把活交给 `modules/coop/index.js`。
 * 业务规则一行都不写在 app 里，方便 `coop-state` 套件不起框架就能测。
 */
import { AppBase } from "../components/base.js"
import { PLUGIN_DSC, PLUGIN, PRIORITY, REG } from "../components/constants.js"
import { config, moduleEnabled } from "../components/config.js"
import { log } from "../components/logger.js"
import { readState } from "../components/state.js"
import * as coop from "../modules/coop/index.js"

export class CompassCoop extends AppBase {
  constructor() {
    super({
      name: PLUGIN,
      dsc: PLUGIN_DSC,
      event: "message",
      priority: PRIORITY,
      rule: [
        /** 顺序即匹配顺序：`#组队结束` / `#组队解散` 必须排在 `#组队` 之前 */
        { reg: REG.coopFinish, fnc: "coopFinish" },
        { reg: REG.coopDissolve, fnc: "coopDissolve" },
        { reg: REG.coopBoard, fnc: "coopBoard" },
        { reg: REG.coopJoin, fnc: "coopJoin" },
        { reg: REG.coopLeave, fnc: "coopLeave" },
      ],
    })

    /**
     * 每分钟扫一遍所有群（§6.4 / §8.3）
     *
     * 六段 cron，秒在最前，与 `Guoba-Plugin/apps/update.js` 的写法一致。
     *
     * `log: false`：框架 `startTask()` 默认按 mark 级打「开始处理 / 完成」，
     * 每分钟两条会把控制台刷满。降到 debug 后仍可在 `log_level: debug` 下看到，
     * 真正的失败由 `sweep()` 内部的 `log("error")` 记录，不会丢。
     *
     * `fnc` **必须是函数**：框架 `loader.js:570` 是 `await i.fnc()` 直接调用，
     * 写成方法名字符串会在真机抛 `i.fnc is not a function`（rule 的 `fnc` 才是字符串）。
     * 也因此 task 只能在 `super()` 之后赋值 —— 构造参数里还拿不到 `this`。
     */
    this.task = [
      { cron: "0 * * * * *", name: "联机扫描", fnc: this.coopSweep.bind(this), log: false },
    ]
  }

  /** 本群联机模块是否开着（关着时静默放行给别的插件） */
  enabled() {
    return moduleEnabled(readState(), this.groupId, "coop") && Boolean(config?.coop?.enabled)
  }

  /** `#组队`：不带参数看图，带参数建队 */
  async coopBoard() {
    if (!this.enabled()) return false
    return this.safe(async () => {
      const arg = String(this.e?.msg ?? "").match(REG.coopBoard)?.[1] ?? ""
      if (arg.trim()) return coop.createFromArg(this, this.e, arg)
      return coop.showBoard(this, this.e)
    })
  }

  async coopJoin() {
    if (!this.enabled()) return false
    return this.safe(async () => coop.join(this, this.e, this.e?.msg?.match(REG.coopJoin)?.[1] ?? ""))
  }

  async coopLeave() {
    if (!this.enabled()) return false
    return this.safe(async () => coop.leave(this, this.e, this.e?.msg?.match(REG.coopLeave)?.[1] ?? ""))
  }

  async coopFinish() {
    if (!this.enabled()) return false
    return this.safe(async () => coop.finish(this, this.e, this.e?.msg?.match(REG.coopFinish)?.[1] ?? ""))
  }

  async coopDissolve() {
    if (!this.enabled()) return false
    return this.safe(async () => coop.dissolve(this, this.e, this.e?.msg?.match(REG.coopDissolve)?.[1] ?? ""))
  }

  /** cron 入口：无 `e`，所以不能走 `safe()`（它失败时要 `reply`） */
  async coopSweep() {
    if (config?.coop?.enabled === false) return false
    try {
      return await coop.sweep()
    } catch (err) {
      log("error", `[Compass][coop] 定时扫描失败：${String(err?.stack ?? err)}`)
      return false
    }
  }
}
