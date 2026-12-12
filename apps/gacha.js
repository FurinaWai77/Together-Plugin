/**
 * 抽卡模块入口（0.10.0：粉球）
 *
 * 与其它 app 同构：只做「判模块开关 → 抽正则参数 → 交给 modules/gacha」。
 * 私聊可用（攒抽与粉球都是个人账，不依赖群），群里有 `#抽卡开关` 时按群生效。
 */
import { AppBase } from "../components/base.js"
import { PLUGIN, PLUGIN_DSC, PRIORITY, REG } from "../components/constants.js"
import { config, moduleEnabled } from "../components/config.js"
import { readState } from "../components/state.js"
import * as gacha from "../modules/gacha/index.js"

export class TogetherGacha extends AppBase {
  constructor() {
    super({
      name: PLUGIN,
      dsc: PLUGIN_DSC,
      event: "message",
      priority: PRIORITY,
      rule: [
        /** 顺序即匹配顺序：清空与查询各有独立前缀，不会与记录规则打架 */
        { reg: REG.gachaTen, fnc: "gachaTen" },
        { reg: REG.gachaSaveSettings, fnc: "gachaSaveSettings" },
        { reg: REG.gachaProbability, fnc: "gachaProbability" },
        { reg: REG.gachaSave, fnc: "gachaSave" },
        { reg: REG.gachaPinkClear, fnc: "gachaPinkClear" },
        { reg: REG.gachaPinkQuery, fnc: "gachaPinkQuery" },
        { reg: REG.gachaPink, fnc: "gachaPink" },
      ],
    })
  }

  /** 全局开关必须开；在群里还要过群级开关，私聊只看全局 */
  enabled() {
    if (!config?.gacha?.enabled) return false
    const gid = this.groupId
    return gid ? moduleEnabled(readState(), gid, "gacha") : true
  }

  async gachaPink() {
    if (!this.enabled()) return false
    return this.safe(async () => gacha.pink(this, this.e, String(this.e?.msg ?? "")))
  }

  async gachaPinkClear() {
    if (!this.enabled()) return false
    return this.safe(async () => gacha.pink(this, this.e, String(this.e?.msg ?? "")))
  }

  async gachaTen() {
    if (!this.enabled()) return false
    return this.safe(async () => gacha.ten(this, this.e, String(this.e?.msg ?? "")))
  }

  async gachaSave() {
    if (!this.enabled()) return false
    return this.safe(async () => gacha.save(this, this.e))
  }

  async gachaSaveSettings() {
    if (!this.enabled()) return false
    return this.safe(async () => gacha.saveSettings(this, this.e, String(this.e?.msg ?? "")))
  }

  async gachaProbability() {
    if (!this.enabled()) return false
    return this.safe(async () => gacha.probabilityCalc(this, this.e, String(this.e?.msg ?? "")))
  }

  async gachaPinkQuery() {
    if (!this.enabled()) return false
    return this.safe(async () => gacha.pink(this, this.e, String(this.e?.msg ?? "")))
  }
}