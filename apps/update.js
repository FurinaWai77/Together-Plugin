/**
 * `#更新罗盘` —— 本插件更新的简写（master）
 *
 * 只做转发，不实现更新逻辑：真正的 git / 依赖 / 重启都在框架的
 * `plugins/other/update.js` 里（见 `modules/update/index.js` 与设计文档 §6）。
 *
 * 优先级单独给 `UPDATE_PRIORITY`：Atlas-Plugin 有一条 `^#(.+)$` 的兜底规则，
 * 更新命令必须在它之前命中，否则消息会被它接住又不认识，表现为「发出去没反应」。
 *
 * 命令名不能以「更新」开头，见 docs/功能与命令.md §4。
 */
import { AppBase } from "../components/base.js"
import { PLUGIN, PLUGIN_DSC, UPDATE_PRIORITY, REG } from "../components/constants.js"
import { forwardUpdate } from "../modules/update/index.js"

export class TogetherUpdate extends AppBase {
  constructor() {
    super({
      name: PLUGIN,
      dsc: PLUGIN_DSC,
      event: "message",
      priority: UPDATE_PRIORITY,
      rule: [{ reg: REG.updateSelf, fnc: "updateSelf", permission: "master" }],
    })
  }

  async updateSelf() {
    /** 框架更新失败会自己回消息；它 return false 说明没接住，那就把命令让出去 */
    return this.safe(() => forwardUpdate(this.e))
  }
}
