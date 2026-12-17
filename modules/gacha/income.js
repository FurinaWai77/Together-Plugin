/**
 * 攒抽计算（**纯函数**，不碰 IO、不看时钟）
 *
 * 一个版本一列，三档各自算原石再折抽数；主线 / 地图 / 商店 / 节庆产出的**纠缠直接加进抽数**。
 * 首充不随版本，单独列出（周年庆重置）；激励两轨也单独列出（设计文档 §五）。
 *
 * `now` 与「当前版本剩余天数」都由调用方注入，套件才能钉死用例。
 */
import {
  DATA_VERSION,
  FESTIVAL,
  FIRST_CHARGE,
  FIRST_CHARGE_TOTAL,
  INCENTIVE,
  MAP,
  MAX_INCENTIVE_DAYS,
  STORY,
  VERSION_ORDER,
  VERSIONS,
  festivalsIn,
  incentiveDays,
} from "./rules.js"

/** 一抽的价格 */
export const GEMS_PER_PULL = 160

/** 三档的名字与「额外给什么」（首充已拆成单独一项，不再占一档） */
export const TIERS = [
  { key: "zero", label: "零氪", monthCard: false, battlePass: false },
  { key: "month", label: "小月卡", monthCard: true, battlePass: false },
  { key: "both", label: "大小月卡", monthCard: true, battlePass: true },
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
  return tierBreakdown(version, days, tier).reduce((total, item) => total + (Number(item.gems) || 0), 0)
}

/**
 * 一个版本内某一档的**纠缠**（主线 / 地图 / 商店 / 节庆）
 *
 * @param {object} version
 */
export function tierPulls(version, tier = TIERS[0]) {
  return tierBreakdown(version, version.days, tier).reduce((total, item) => total + (Number(item.pulls) || 0), 0)
}

/**
 * 首充双倍还能拿多少原石
 *
 * @param {number[]} consumed 已买的档位面额，例如 `[6480]`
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
 * @returns {{columns: object[], rows: object[], incentives: object[], firstCharge: {gems:number,pulls:string}}}
 */
export function saveTable({ currentVersion, remainingDays, save }) {
  const span = Math.max(1, Math.min(Number(save?.跨度) || 3, 3))
  const start = VERSION_ORDER.indexOf(String(currentVersion))
  const versions = start < 0 ? [DATA_VERSION] : VERSION_ORDER.slice(start, start + span)

  const columns = versions.map(name => {
    const version = VERSIONS[name]
    const isCurrent = name === versions[0]
    const days = start >= 0 && isCurrent ? Math.max(0, Math.min(Number(remainingDays) || 0, version.days)) : version.days
    return { name, version, isCurrent, days }
  })

  const rows = TIERS.map(tier => ({
    key: tier.key,
    label: tier.label,
    cells: columns.map(({ version, days }) => {
      if (!days) return 0
      /** 原石折整抽；主线/地图/商店/节庆/纪行的纠缠直接加在抽数上 */
      return toPulls(tierGems(version, days, tier)) + tierPulls(version, tier)
    }),
  }))

  const incentives = []
  for (const track of ["看播", "直播"]) {
    const pref = save?.激励?.[track]
    if (!pref?.开) continue
    const activeDays = incentiveDays(track, pref.天数)
    const gems = incentiveGems(track, activeDays)
    incentives.push({
      key: track,
      label: `${track === "看播" ? "看直播打卡" : "每日开播任务"}（${activeDays} 天）`,
      cells: columns.map(({ days }) => days ? toPullsText(gems) : "0"),
    })
  }

  /** 首充不跟版本：单独一项，只在周年庆重置 */
  const charge = firstChargeGems(save?.首充已氪 ?? [])
  const firstCharge = {
    gems: charge,
    pulls: toPullsText(charge),
    /** 已买档位（展示用） */
    consumed: [...(save?.首充已氪 ?? [])],
  }

  return { columns, rows, incentives, firstCharge }
}

/**
 * 明细：某一档在一个版本里逐项拆开（`#攒抽设置` 的「计算明细」用）
 *
 * 原石项给 `gems`，纠缠项给 `pulls`；活动等固定项按整版未领估算。
 */
export function tierBreakdown(version, days, tier) {
  const span = Math.max(0, Math.min(Number(days) || 0, Number(version.days) || 0))
  if (!span) return []
  const items = [
    { label: "每日委托", detail: `${version.每日} × ${span} 天`, gems: version.每日 * span },
    { label: "版本活动", detail: `${version.活动} × 1`, gems: version.活动 },
    {
      label: "深境螺旋",
      detail: `${version.深渊} × ${version.深渊期数}`,
      gems: version.深渊 * version.深渊期数,
    },
    {
      label: "幻想真境剧诗",
      detail: `${version.剧诗}${version.月谕 ? ` + 月谕 ${version.月谕}` : ""} × ${version.剧诗期数}`,
      gems: (version.剧诗 + (version.月谕 || 0)) * version.剧诗期数,
    },
    { label: "幽境危战", detail: `${version.危战} × ${version.危战期数}`, gems: version.危战 * version.危战期数 },
    { label: "版本更新补偿", detail: `${version.补偿} × 1`, gems: version.补偿 },
    { label: "前瞻兑换码", detail: `${version.前瞻} × 1`, gems: version.前瞻 },
  ]
  if (tier.monthCard) {
    const cardDays = Math.min(span, 90)
    items.splice(1, 0, { label: "小月卡", detail: `${version.月卡} × ${cardDays} 天`, gems: version.月卡 * cardDays })
  }
  if (tier.battlePass) {
    items.push({
      label: "大月卡（纪行）",
      detail: `${version.纪行} 原石 + ${version.纪行纠缠} 纠缠`,
      gems: version.纪行,
      pulls: version.纪行纠缠,
    })
  }

  /** 纠缠项：直接计入抽数 */
  if (version.主线章数) {
    items.push({
      label: "主线任务",
      detail: `${STORY.gems} 原石 × ${version.主线章数} 章 + ${STORY.pulls * version.主线章数} 纠缠`,
      gems: STORY.gems * version.主线章数,
      pulls: STORY.pulls * version.主线章数,
    })
  }
  if (version.地图块数) {
    items.push({ label: "地图探索", detail: `${MAP.pulls} 纠缠 × ${version.地图块数} 块`, gems: 0, pulls: MAP.pulls * version.地图块数 })
  }
  if (version.商店期数 && version.商店) {
    items.push({
      label: "商店兑换",
      detail: `${version.商店} 纠缠 × ${version.商店期数} 期`,
      gems: 0,
      pulls: version.商店 * version.商店期数,
    })
  }
  for (const festival of festivalsIn(version)) {
    items.push({
      label: festival.label,
      detail: `${festival.gems} 原石（邮件） + ${festival.pulls} 纠缠（签到）`,
      gems: festival.gems,
      pulls: festival.pulls,
    })
  }
  return items
}
