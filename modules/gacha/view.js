/**
 * 粉球图的 view model（纯数据，不含 DOM 字符串）
 *
 * 模板只负责摆位置；这里把四项折成「一行一项 + 合计」的结构，
 * 断言可以完全不碰浏览器（与联机模块同一套做法）。
 */
import { formatDateTime } from "../../components/time.js"
import { pinkPulls } from "./parse.js"

/**
 * @param {{粉球?:number, 原石?:number, 结晶?:number, 星辉?:number, updatedAt?:number}} values
 * @param {number} [now] 更新时间缺失时的兜底
 */
export function pinkData(values, now = Date.now()) {
  const pulls = pinkPulls(values)
  const stones = Number(values?.原石) || 0
  const crystals = Number(values?.结晶) || 0
  const starglitter = Number(values?.星辉) || 0

  return {
    title: "粉球 · 当前可抽",
    total: pulls.total,
    rows: [
      {
        label: "粉球",
        detail: `${pulls.粉球}`,
        pulls: `${pulls.粉球}`,
        note: "",
      },
      {
        label: "原石 + 结晶",
        detail: `${stones} + ${crystals}`,
        pulls: `${pulls.fromStone}`,
        note: `余 ${pulls.remainderStone}`,
      },
      {
        label: "星辉",
        detail: `${starglitter}`,
        pulls: `${pulls.fromStarglitter}`,
        note: `余 ${pulls.remainderStarglitter}`,
      },
    ],
    updatedAt: formatDateTime(Number(values?.updatedAt) || now),
    tip: "星辉按可换抽数折算，兑换后请更新数量",
  }
}