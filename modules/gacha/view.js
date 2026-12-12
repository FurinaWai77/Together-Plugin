/**
 * 抽卡模块的 view model（**纯数据**，不含 DOM 字符串）
 *
 * 模板只负责摆位置；断言可以完全不碰浏览器（与联机模块同一套做法）。
 * 三张图各一个构造函数：粉球、攒抽表、攒抽设置。
 */
import { formatDateTime } from "../../components/time.js"
import { tierBreakdown, TIERS, toPulls } from "./income.js"
import { pinkPulls } from "./parse.js"
import { DATA_VERSION, VERSIONS } from "./rules.js"
import { settingsSummary } from "./settings.js"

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
/**
 * 攒抽表：四档 × 版本列，外加激励两行
 *
 * @param {{columns: object[], rows: object[], incentives: object[]}} table `saveTable()` 的结果
 * @param {string} currentVersion 当前版本号（列头标「余 N 天」用）
 */
export function saveData(table, currentVersion) {
  const columns = table.columns.map(({ name, days }) => ({
    label: name === currentVersion ? `${name}（余 ${days} 天）` : name,
  }))

  /** 数值列右对齐、小数点对齐：统一补成字符串，模板只负责 text-align */
  const rows = table.rows.map(row => ({ label: row.label, cells: row.cells.map(String) }))
  const incentives = table.incentives.map(row => ({ label: row.label, cells: row.cells.map(String) }))

  return {
    title: "攒抽 · 各版本可攒",
    columns,
    rows,
    incentives,
    dataVersion: DATA_VERSION,
    tip: "估算，非游戏内保证；星尘按商店每月 5 抽计，激励未计入四档",
  }
}

/**
 * 攒抽设置页：摘要 + 某一档的逐项明细 + 可修改指令
 *
 * 明细固定用「大小月卡」档展示：它包含月卡与纪行，最能说明钱从哪来。
 *
 * @param {object} save
 * @param {{version: string, days: number}} current
 */
export function settingsData(save, current) {
  const version = VERSIONS[current.version] ?? VERSIONS[DATA_VERSION]
  const days = Math.min(Number(current.days) || version.days, version.days)
  const tier = TIERS.find(item => item.key === "both")
  const items = tierBreakdown(version, days, tier).map(item => ({
    label: item.label,
    detail: item.detail,
    pulls: String(toPulls(item.gems)),
  }))

  return {
    title: "攒抽设置",
    summary: settingsSummary(save),
    detailTitle: `${current.version}（${days} 天）· ${tier.label} 明细`,
    items,
    commands: [
      "#攒抽设置 首充 已氪 6480",
      "#攒抽设置 首充 重置",
      "#攒抽设置 激励 开 看播 5",
      "#攒抽设置 激励 开 直播 20",
      "#攒抽设置 激励 关 看播",
      "#攒抽设置 跨度 2",
      "#攒抽设置 重置",
    ],
    dataVersion: DATA_VERSION,
    tip: "只改自己账号的预设；星尘不读余额，按每月 5 抽计",
  }
}

/**
 * 十连结果：两行五列卡面
 *
 * @param {{stars:number, name:string}[]} draws
 * @param {{five:number, four:number, fiveNames:string[]}} summary
 * @param {{remaining:number, pool:string}} meta
 */
export function tenData(draws, summary, meta) {
  const cards = draws.map(draw => ({
    stars: draw.stars,
    name: draw.name,
    /** 五星/四星标一下星级颜色，模板按 stars 上色 */
    art: "",
  }))
  return {
    title: "模拟十连",
    subtitle: `${meta.pool}池 · 今日剩余 ${Number.isFinite(meta.remaining) ? meta.remaining : "不限"} 次`,
    summary: summary.five
      ? `五星 ${summary.five} 个：${summary.fiveNames.join("、")}`
      : `四星 ${summary.four} 个 · 未出五星`,
    rows: [cards.slice(0, 5), cards.slice(5)],
    tip: "模拟结果，不代表游戏内真实事件；不消耗任何资源",
  }
}
