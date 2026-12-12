/** `#联机开关` / `#路线开关` / `#抽卡开关` —— 群级模块开关（master） */
import { AppBase } from "../components/base.js"
import { PLUGIN_DSC, PLUGIN, PRIORITY, REG, MODULE_TITLES, MODULES } from "../components/constants.js"
import { config, moduleEnabled } from "../components/config.js"
import { readState, toggle } from "../components/state.js"

/** 提示里要写的锅巴字段名（与 guoba/*.js 的 label 保持一致） */
const SETTING_LABELS = { coop: "启用联机", route: "启用路线查询", gacha: "启用抽卡" }

export class TogetherAdmin extends AppBase {
  constructor() {
    super({
      name: PLUGIN,
      dsc: PLUGIN_DSC,
      event: "message",
      priority: PRIORITY,
      rule: [
        { reg: REG.coopSwitch, fnc: "coopSwitch", permission: "master" },
        { reg: REG.routeSwitch, fnc: "routeSwitch", permission: "master" },
        { reg: REG.gachaSwitch, fnc: "gachaSwitch", permission: "master" },
      ],
    })
  }

  async coopSwitch() {
    return this.safe(() => this.switchModule("coop"))
  }

  async routeSwitch() {
    return this.safe(() => this.switchModule("route"))
  }

  async gachaSwitch() {
    return this.safe(() => this.switchModule("gacha"))
  }

  /**
   * 切换本群模块开关
   *
   * 显式值写进 data/state.json（只记切换过的群），没切换过的群跟着全局配置走。
   */
  async switchModule(module) {
    const gid = this.groupId
    if (!gid) return this.reply(`请在群里用这条命令（${MODULE_TITLES[module]}开关按群生效）`)

    const state = readState()
    const next = toggle(state, gid, module, moduleEnabled(state, gid, module))
    const title = MODULE_TITLES[module]
    const lines = [`本群「${title}」已${next ? "开启" : "关闭"}。`]

    /** 全局配置关着的时候，群开关开着也没用，得说清楚 */
    if (next && !config[module].enabled) {
      const label = SETTING_LABELS[module] ?? module
      lines.push(`请先在锅巴面板打开「${label}」，本群才能使用。`)
    }

    /** 顺带把另外几个模块的当前状态列出来，省得一条条试 */
    const others = MODULES.filter(m => m !== module).map(m => {
      const on = moduleEnabled(state, gid, m)
      return `${MODULE_TITLES[m]}${on ? "开" : "关"}`
    })
    lines.push(`本群其他模块：${others.join(" · ")}`)
    return this.reply(lines.join("\n"))
  }
}