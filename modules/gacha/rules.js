/**
 * 抽卡的版本数据（**唯一的数值来源**）
 *
 * 口径对齐 bilibili「更好的原神·攒抽计算器」：
 *   - 版本周期 42 天，上下半各 21 天；卡池期次与自然月重置日决定「期数」
 *   - 每项按网站展示的单位写：原石项写原石，纠缠项（主线/地图/商店/节庆）单独记「抽」
 *   - 首充不随版本，单独展示，周年庆重置（见 `FIRST_CHARGE`）
 *
 * 游戏版本更新时只改这张表；未来版本只需补「是否更新地图 / 是否有主线」。
 */

import { DAY_MS, gameDay } from "../../components/time.js"

/** 版本列的上限（`#攒抽设置 跨度` 只能在这个范围内调） */
export const MAX_SPAN = 3

/** 版本列默认跨度 */
export const DEFAULT_SPAN = 3

/** 一个版本多少天（网站为 42 天，上下半各 21 天） */
export const VERSION_DAYS = 42

/** 每版卡池期数（上下半），也是活动/纪行的分摊单位 */
export const PHASES_PER_VERSION = 2

/**
 * 各版本收入
 *
 * 单位：
 * - `每日 / 月卡` 每天原石；`纪行 / 活动 / 补偿 / 前瞻` 每版原石
 * - `深渊 / 剧诗 / 危战` 每期原石，`*期数` 是一版有几期（默认 2）
 * - `商店` 每期纠缠数（网站：5 纠缠/期）
 * - `主线章数` 每章 250 原石 + 1 纠缠；`地图块数` 每块 25 纠缠
 * - `月谕` 剧诗月谕模式每期额外原石（网站默认开启）
 */
export const VERSIONS = {
  "7.2": {
    days: VERSION_DAYS,
    start: "2026-11-04T06:00:00+08:00",
    每日: 60,
    月卡: 90,
    纪行: 680,
    纪行纠缠: 4,
    活动: 1800,
    深渊: 800,
    深渊期数: 2,
    剧诗: 1000,
    剧诗期数: 2,
    月谕: 200,
    危战: 450,
    危战期数: 2,
    补偿: 600,
    前瞻: 300,
    商店: 5,
    商店期数: 2,
    主线章数: 2,
    地图块数: 1,
  },
  "7.3": {
    days: VERSION_DAYS,
    start: "2026-12-16T06:00:00+08:00",
    每日: 60,
    月卡: 90,
    纪行: 680,
    纪行纠缠: 4,
    活动: 1800,
    深渊: 800,
    深渊期数: 2,
    剧诗: 1000,
    剧诗期数: 2,
    月谕: 200,
    危战: 450,
    危战期数: 2,
    补偿: 600,
    前瞻: 300,
    商店: 5,
    商店期数: 2,
    主线章数: 2,
    地图块数: 0,
  },
  "7.4": {
    days: VERSION_DAYS,
    start: "2027-01-27T06:00:00+08:00",
    每日: 60,
    月卡: 90,
    纪行: 680,
    纪行纠缠: 4,
    活动: 1800,
    深渊: 800,
    深渊期数: 2,
    剧诗: 1000,
    剧诗期数: 2,
    月谕: 200,
    危战: 450,
    危战期数: 2,
    补偿: 600,
    前瞻: 300,
    商店: 5,
    商店期数: 2,
    /** 7.4 无主线，但开了新地图 */
    主线章数: 0,
    地图块数: 1,
  },
}

/** 版本列顺序 */
export const VERSION_ORDER = Object.keys(VERSIONS)

/** 最新的数据版本：图上标这一行 */
export const DATA_VERSION = VERSION_ORDER[VERSION_ORDER.length - 1]

/** 主线每章的原石与纠缠 */
export const STORY = { gems: 250, pulls: 1 }

/** 地图每块的纠缠（网站：25 纠缠/块） */
export const MAP = { pulls: 25 }

/** 剧诗月谕模式每期额外原石 */
export const THEATER_LUNAR_BONUS = 200

/**
 * 节庆奖励：海灯节 / 周年庆各一份
 *
 * 网站只记了 10 纠缠（签到 7 天）；1600 原石是邮件发放，网站漏了，这里补上。
 */
export const FESTIVAL = {
  海灯节: { gems: 1600, pulls: 10 },
  周年庆: { gems: 1600, pulls: 10 },
}

/**
 * 首充双倍档位
 *
 * `extra` 是双倍带来的**额外**原石（等于档位本身的面额），六档合计 13,080。
 * **不随版本**：单独展示，周年庆时用 `#攒抽设置 首充 重置` 清空已购买档位。
 */
export const FIRST_CHARGE = [
  { amount: 60, extra: 60 },
  { amount: 300, extra: 300 },
  { amount: 980, extra: 980 },
  { amount: 1980, extra: 1980 },
  { amount: 3280, extra: 3280 },
  { amount: 6480, extra: 6480 },
]

/** 首充全档额外原石（未扣任何已买档位时） */
export const FIRST_CHARGE_TOTAL = FIRST_CHARGE.reduce((sum, item) => sum + item.extra, 0)

/**
 * 激励两轨（累计天数 → 原石）
 *
 * 数据来自活动页：两个自然日任务看板，档位一般不变，但**不写死在逻辑里**，
 * 换活动时改这张表即可。累计天数取「已达成」的最大档，不是逐天累加。
 */
export const INCENTIVE = {
  看播: [
    { days: 1, gems: 50 },
    { days: 5, gems: 50 },
    { days: 10, gems: 100 },
    { days: 20, gems: 100 },
    { days: 30, gems: 200 },
    { days: 40, gems: 200 },
  ],
  直播: [
    /** 第 1 天的独立单日任务：与下面的 1 天档位互不影响，0 天拿不到 */
    { days: 1, gems: 50 },
    { days: 1, gems: 200 },
    { days: 5, gems: 600 },
    { days: 10, gems: 1000 },
    { days: 20, gems: 1000 },
    { days: 30, gems: 1000 },
    { days: 40, gems: 1000 },
  ],
}

/** 激励天数上限（表里最大档） */
export const MAX_INCENTIVE_DAYS = 40

/** 直播轨开启后的最低天数（用户 2026-12-15 定：只要开启至少 5 天） */
export const LIVE_MIN_DAYS = 5

/** 旧档只在计算和展示时应用最低天数，避免修改粉球时顺带改写直播设置。 */
export const incentiveDays = (track, days) => track === "直播" ? Math.max(LIVE_MIN_DAYS, days) : days

/**
 * 按日期推版本：锚点 7.3 开池时间 + 42 天一个版本
 *
 * @param {number} now
 * @returns {{version: string, start: number, end: number, remainingDays: number}|null}
 */
export function versionAt(now = Date.now()) {
  const anchor = Date.parse(VERSIONS["7.3"].start)
  if (!Number.isFinite(anchor)) return null
  const diff = now - anchor
  const offset = Math.floor(diff / (VERSION_DAYS * DAY_MS))
  const [major, minor] = "7.3".split(".").map(Number)
  const version = `${major}.${minor + offset}`
  const start = anchor + offset * VERSION_DAYS * DAY_MS
  const end = start + VERSION_DAYS * DAY_MS - 1
  // 06:00 开池，04:00 换日。换版前两小时旧版的 42 个游戏日已经结束。
  const remainingDays = Math.max(0, VERSION_DAYS - (gameDay(now) - gameDay(start)))
  return { version, start, end, remainingDays }
}

/** 上海时区的农历新年（海灯节）日期，找不到返回 null */
export function lanternRiteDate(year) {
  const known = { 2027: "2027-02-06", 2030: "2030-02-03" }
  if (known[year]) return known[year]
  try {
    const fmt = new Intl.DateTimeFormat("en-US-u-ca-chinese", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric" })
    const start = Date.parse(`${year}-01-20T12:00:00+08:00`)
    for (let t = start; t < Date.parse(`${year}-02-22T12:00:00+08:00`); t += 86_400_000) {
      const parts = fmt.formatToParts(new Date(t))
      const month = parts.find(p => p.type === "month")?.value
      const day = parts.find(p => p.type === "day")?.value
      if (month === "1" && day === "1") return new Date(t + 8 * 3_600_000).toISOString().slice(0, 10)
    }
  } catch {}
  return null
}

/**
 * 版本窗口内落到的节庆奖励
 *
 * @param {object} version
 * @returns {{label: string, pulls: number}[]}
 */
export function festivalsIn(version) {
  const start = Date.parse(version.start)
  if (!Number.isFinite(start)) return []
  const end = start + (Number(version.days) || VERSION_DAYS) * 86_400_000
  const out = []
  for (const year of new Set([new Date(start).getUTCFullYear(), new Date(end).getUTCFullYear()])) {
    for (const [label, date] of [
      ["海灯节", lanternRiteDate(year)],
      ["周年庆", `${year}-09-28`],
    ]) {
      const t = Date.parse(`${date}T00:00:00+08:00`)
      if (Number.isFinite(t) && t >= start && t < end) out.push({ label, ...FESTIVAL[label] })
    }
  }
  return out
}
