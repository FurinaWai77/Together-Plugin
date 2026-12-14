/**
 * 粉球计算器的文本出口
 *
 * 只有查询命令（`#我的粉球`）回文本；记录与清空一律出图。
 * 句子都在这里，模板与 view 不写面向用户的文案。
 */
import { formatDateTime } from "../../components/time.js"
import { pinkPulls } from "./parse.js"

/** `#我的粉球`：四项数值 + 当前可抽 */
export function pinkQueryText(values, now = Date.now()) {
  const pulls = pinkPulls(values)
  const stones = Number(values?.原石) || 0
  const crystals = Number(values?.结晶) || 0
  const starglitter = Number(values?.星辉) || 0
  const when = formatDateTime(Number(values?.updatedAt) || now)

  return [
    `粉球 ${pulls.粉球} 个 · 原石 ${stones} · 结晶 ${crystals} · 星辉 ${starglitter} 个`,
    `可抽 ${pulls.total} 次（粉球 ${pulls.粉球} + 原石 ${pulls.fromStone} + 星辉 ${pulls.fromStarglitter}）`,
    `更新于 ${when}`,
    "按已记录的数量估算，非游戏内保证。",
  ].join("\n")
}
