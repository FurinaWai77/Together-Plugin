/** `#联机帮助` —— 帮助图（全部命令一页） */
import { AppBase } from "../components/base.js"
import { PLUGIN_DSC, PLUGIN, PRIORITY, REG } from "../components/constants.js"
import { renderOrFallback, TPL } from "../components/render.js"
import { gachaHelpData, gachaHelpText, helpData, helpText } from "../resources/help/help-cfg.js"

export class TogetherHelp extends AppBase {
  constructor() {
    super({
      name: PLUGIN,
      dsc: PLUGIN_DSC,
      event: "message",
      priority: PRIORITY,
      rule: [
        { reg: REG.gachaHelp, fnc: "gachaHelp" },
        { reg: REG.helpSelf, fnc: "helpSelf" },
      ],
    })
  }

  /** `#抽卡帮助`：抽卡模块的全部指令一页 */
  async gachaHelp() {
    return this.safe(() => renderOrFallback(this, this.e, TPL.help, gachaHelpData, gachaHelpText()))
  }

  async helpSelf() {
    return this.safe(() => renderOrFallback(this, this.e, TPL.help, helpData, helpText()))
  }
}
