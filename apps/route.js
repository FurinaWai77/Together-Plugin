/**
 * 路线查询入口
 *
 * 与其它 app 同构：只做「判模块开关、抽正则参数、把活交给 modules/route」。
 * 与联机不同，路线**没有定时任务** —— 路线图是静态图片，
 * 不需要扫描，也不需要落盘（词条表本身就是代码里的常量）。
 */
import { AppBase } from "../components/base.js"
import { PLUGIN_DSC, PLUGIN, PRIORITY, REG } from "../components/constants.js"
import { config, moduleEnabled } from "../components/config.js"
import { readState } from "../components/state.js"
import * as route from "../modules/route/index.js"

export class CompassRoute extends AppBase {
  constructor() {
    super({
      name: PLUGIN,
      dsc: PLUGIN_DSC,
      event: "message",
      priority: PRIORITY,
      /**
       * 顺序即匹配顺序：`#路线 <词条>` 放最前，但它以 `#路线` 开头，
       * 不会吃掉下面几条（那几条开头是 `#上限`/`#锄地`/`#单人`/`#萌新`）。
       * `#锄地指令` 与 `#锄地挖矿指令` 同以 `#锄地` 开头，靠正则的 `$` 锚定区分。
       */
      rule: [
        { reg: REG.routeQuery, fnc: "routeQuery" },
        { reg: REG.routeMenu, fnc: "routeMenu" },
        { reg: REG.routeLimits, fnc: "routeLimits" },
        { reg: REG.routeMining, fnc: "routeMining" },
        { reg: REG.routeGather, fnc: "routeGather" },
        { reg: REG.routeStarter, fnc: "routeStarter" },
        { reg: REG.routeTips, fnc: "routeTips" },
      ],
    })
  }

  /** 本群路线模块是否开着（关着时静默放行给别的插件） */
  enabled() {
    return moduleEnabled(readState(), this.groupId, "route") && Boolean(config?.route?.enabled)
  }

  /** `#路线 [词条]`：带词条查图，不带词条给引导 */
  async routeQuery() {
    if (!this.enabled()) return false
    return this.safe(async () => {
      const arg = String(this.e?.msg ?? "").match(REG.routeQuery)?.[1] ?? ""
      if (arg.trim()) return route.query(this, arg)
      return route.guide(this)
    })
  }

  /** `#锄地指令`：菜单图（五条入口 + 词条分类） */
  async routeMenu() {
    if (!this.enabled()) return false
    return this.safe(async () => route.menu(this, this.e))
  }

  async routeLimits() {
    if (!this.enabled()) return false
    return this.safe(async () => route.showBoard(this, this.e, "limits"))
  }

  async routeMining() {
    if (!this.enabled()) return false
    return this.safe(async () => route.showBoard(this, this.e, "mining"))
  }

  async routeGather() {
    if (!this.enabled()) return false
    return this.safe(async () => route.showBoard(this, this.e, "gather"))
  }

  async routeStarter() {
    if (!this.enabled()) return false
    return this.safe(async () => route.showBoard(this, this.e, "starter"))
  }

  async routeTips() {
    if (!this.enabled()) return false
    return this.safe(async () => route.showBoard(this, this.e, "tips"))
  }
}
