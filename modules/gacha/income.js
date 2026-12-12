/**
 * 攒抽计算（**纯函数**，不碰 IO、不看时钟）
 *
 * 一个版本一列，四档各自算原石再折抽数；首充只落当前版本；
 * 激励两轨单独折算，不计入四档（设计文档 §五）。
 *
 * `now` 与「当前版本剩余天数」都由调用方注入，套件才能钉死用例。
 */
import { FIRST_CHARGE, FIRST_CHARGE_TOTAL, INCENTIVE, MAX_INCENTIVE_DAYS, VERSIONS } from "./rules.js"

/** 一抽的价格 */
export const GEMS_PER_PULL = 160

/** 四档的名字与「额外给什么」 */
export const TIERS = [
  { key: "zero", label: "零氪", monthCard: false, battlePass: false, firstCharge: false },
  { key: "month", label: "小月卡", monthCard: true, battlePass: false, firstCharge: false },
  { key: "both", label: "大小月卡", monthCard: true, battlePass: true, firstCharge: false },
  { key: "first", label: "大小月卡 + 首充", monthCard: true, battlePass: true, firstCharge: true },
]

/** 原石 → 整抽（四档用；不足一抽的零头不显示） */
export const toPulls = gems => Math.floor(Number(gems) / GEMS_PER_PULL)

/** 原石 → 抽数，保留一位小数（激励两轨用） */
export const toPullsText = gems => {
  const value = Math.round((Number(gems) / GEMS_PER_PULL) * 10) / 10
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

/**
 * 一个版本内某一档的原石
 *
 * @param {object} version `VERSIONS` 里的一条
 * @param {number} days 该版本覆盖的天数（当前版本按剩余天数）
 * @param {object} tier `TIERS` 里的一条
 */
export function tierGems(version, days, tier) {
  const span = Math.max(0, Math.min(Number(days) || 0, Number(version.days) || 0))
  let gems =
    version.每日 * span +
    version.活动 +
    version.深渊 * version.深渊期数 +
    version.剧诗 * version.剧诗期数 +
    version.危战 +
    version.补偿 +
    version.前瞻
  /** 月卡单次上限 90 天，与游戏内一致 */
  if (tier.monthCard) gems += version.月卡 * Math.min(span, 90)
  if (tier.battlePass) gems += version.纪行
  return gems
}

/**
 * 首充双倍还能拿多少原石
 *
 * @param {number[]} consumed 已氪的档位面额，例如 `[6480]`
 */
export function firstChargeGems(consumed = []) {
  const used = new Set((consumed ?? []).map(Number))
  const extra = FIRST_CHARGE.filter(item => !used.has(item.amount)).reduce((sum, item) => sum + item.extra, 0)
  return Math.min(FIRST_CHARGE_TOTAL, extra)
}

/**
 * 激励一条轨道的原石
 *
 * 每个档位是**一张独立奖励卡**：达到累计天数就能领一次，所以总和是
 * 「累计天数 ≤ 设定天数」的档位**相加**（40 天看播 = 50+50+100+100+200+200 = 700）。
 *
 * @param {"看播"|"直播"} track
 * @param {number} days
 */
export function incentiveGems(track, days) {
  const list = INCENTIVE[track] ?? []
  const limit = Math.max(0, Math.min(Number(days) || 0, MAX_INCENTIVE_DAYS))
  let gems = 0
  for (const item of list) if (item.days <= limit) gems += item.gems
  return gems
}

/**
 * 算出整张表
 *
 * @param {object} opts
 * @param {string} opts.currentVersion 当前版本号（不在表里时用最后一个）
 * @param {number} opts.remainingDays 当前版本还剩几天
 * @param {object} opts.save 用户预设（跨度、首充已氪、激励）
 * @returns {{columns: object[], rows: object[], incentives: object[]}}
 */
export function saveTable({ currentVersion, remainingDays, save }) {
  const span = Math.max(1, Math.min(Number(save?.跨度) || 3, 3))
  const order = Object.keys(VERSIONS)
  const start = Math.max(0, order.indexOf(String(currentVersion)))
  const versions = order.slice(start, start + span)

  const columns = versions.map(name => {
    const version = VERSIONS[name]
    const isCurrent = name === versions[0] && name === String(currentVersion)
    const days = isCurrent ? Math.max(0, Math.min(Number(remainingDays) || 0, version.days)) : version.days
    return { name, version, isCurrent, days }
  })

  const consumed = save?.首充已氪 ?? []
  const firstExtra = firstChargeGems(consumed)

  const rows = TIERS.map(tier => ({
    key: tier.key,
    label: tier.label,
    cells: columns.map(({ version, days, isCurrent }) => {
      let gems = tierGems(version, days, tier)
      if (tier.firstCharge && isCurrent) gems += firstExtra
      /** 星尘月兑换按「抽」记，直接加在抽数上（不折原石） */
      return toPulls(gems) + (Number(version.星尘) || 0)
    }),
  }))

  const incentives = []
  for (const track of ["看播", "直播"]) {
    const pref = save?.激励?.[track]
    if (!pref?.开) continue
    const gems = incentiveGems(track, pref.天数)
    incentives.push({
      key: track,
      label: `${track === "看播" ? "看直播打卡" : "每日开播任务"}（${pref.天数} 天）`,
      cells: columns.map(() => toPullsText(gems)),
    })
  }

  return { columns, rows, incentives }
}

/**
 * 明细：某一档在一个版本里逐项拆开（`#攒抽设置` 的「计算明细」用）
 *
 * 只拆原石项，星尘另列一行抽数。
 */
export function tierBreakdown(version, days, tier) {
  const span = Math.max(0, Math.min(Number(days) || 0, Number(version.days) || 0))
  const items = [
    { label: "每日委托", detail: `${version.每日} × ${span} 天`, gems: version.每日 * span },
    { label: "活动", detail: `${version.活动} × 1`, gems: version.活动 },
    { label: "深境螺旋", detail: `${version.深渊} × ${version.深渊期数}`, gems: version.深渊 * version.深渊期数 },
    { label: "幻想真境剧诗", detail: `${version.剧诗} × ${version.剧诗期数}`, gems: version.剧诗 * version.剧诗期数 },
    { label: "幽境危战", detail: `${version.危战} × 1`, gems: version.危战 },
    { label: "版本补偿", detail: `${version.补偿} × 1`, gems: version.补偿 },
    { label: "前瞻直播", detail: `${version.前瞻} × 1`, gems: version.前瞻 },
  ]
  if (tier.monthCard) {
    const cardDays = Math.min(span, 90)
    items.splice(1, 0, { label: "小月卡", detail: `${version.月卡} × ${cardDays} 天`, gems: version.月卡 * cardDays })
  }
  if (tier.battlePass) items.push({ label: "大月卡（纪行）", detail: `${version.纪行} × 1`, gems: version.纪行 })
  return items
}