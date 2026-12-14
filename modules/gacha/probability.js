/**
 * `#抽卡概率` 的参数解析与展示数据（纯函数）
 *
 * 口径见 `docs/模块-抽卡设计.md` §二 / §三：
 *
 *   `#抽卡概率 180`
 *   `#抽卡概率 180 垫30 大保底 明光1`
 *   `#抽卡概率 180 武器 垫50 命定1 精2`
 *   `#抽卡概率 180 2命`
 *
 * 默认：角色池、未持有、小保底、垫 0、**明光未知**（按长期分布加权）。
 * 非法输入返回 `invalid`，调用方静默（不回复）。
 */
import { probability } from "./model.js"

export const PROB_KIND = {
  none: "none",
  invalid: "invalid",
  probability: "probability",
}

/** 抽数上限（模型是为这个量级调的，再大也没意义） */
export const MAX_PULLS = 1500

/** 垫抽上限：角色 90 抽硬保底、武器 80 */
const PITY_MAX = { 角色: 89, 武器: 79 }

/** 明光档位上限（角色）、命定上限（武器） */
const MYSTIC_MAX = 3
const FATE_MAX = 1

/** 目标命座 / 精练的显示上限 */
const TARGET_CONSTELLATION_MAX = 6
const TARGET_REFINE_MAX = 5

/**
 * 解析一条 `#抽卡概率` 消息
 *
 * @param {string} msg
 * @returns {{kind: string, pulls?: number, pool?: "角色"|"武器", pity?: number,
 *   guaranteed?: boolean, mystic?: number, fate?: number, target?: number}}
 */
export function parseProbabilityMessage(msg) {
  const text = String(msg ?? "").trim()
  const m = /^#抽卡概率(?:\s+([\s\S]*))?$/.exec(text)
  if (!m) return { kind: PROB_KIND.none }

  const rest = (m[1] ?? "").trim()
  if (!rest) return { kind: PROB_KIND.invalid }

  const state = { pool: "角色", pity: 0, guaranteed: false }
  let pulls
  let target
  let seenPool = false
  let seenPity = false
  let seenMystic = false
  let seenFate = false
  let targetPool

  for (const token of rest.split(/\s+/).filter(Boolean)) {
    /** 抽数：`180` 或 `180抽`，且只能出现一次 */
    const pullMatch = /^(\d+)抽?$/.exec(token)
    if (pullMatch && pulls === undefined) {
      pulls = Number(pullMatch[1])
      continue
    }

    if (token === "角色" || token === "武器") {
      if (seenPool) return { kind: PROB_KIND.invalid }
      state.pool = token
      seenPool = true
      continue
    }

    if (token === "大保底") {
      if (state.guaranteed) return { kind: PROB_KIND.invalid }
      state.guaranteed = true
      continue
    }

    const pity = /^垫(\d+)$/.exec(token)
    if (pity) {
      if (seenPity) return { kind: PROB_KIND.invalid }
      state.pity = Number(pity[1])
      seenPity = true
      continue
    }

    const mystic = /^明光(\d+)$/.exec(token)
    if (mystic) {
      if (seenMystic) return { kind: PROB_KIND.invalid }
      state.mystic = Number(mystic[1])
      seenMystic = true
      continue
    }

    const fate = /^命定(\d+)$/.exec(token)
    if (fate) {
      if (seenFate) return { kind: PROB_KIND.invalid }
      state.fate = Number(fate[1])
      seenFate = true
      continue
    }

    const constellation = /^(\d+)命$/.exec(token)
    if (constellation) {
      if (targetPool) return { kind: PROB_KIND.invalid }
      target = Number(constellation[1])
      targetPool = "角色"
      continue
    }

    const refine = /^精(\d+)$/.exec(token)
    if (refine) {
      if (targetPool) return { kind: PROB_KIND.invalid }
      target = Number(refine[1])
      targetPool = "武器"
      continue
    }

    /** 认不出来的 token：整条判非法 */
    return { kind: PROB_KIND.invalid }
  }

  if (!Number.isInteger(pulls) || pulls < 1 || pulls > MAX_PULLS) return { kind: PROB_KIND.invalid }

  const pool = state.pool
  const pityMax = PITY_MAX[pool]
  if (!Number.isInteger(state.pity) || state.pity < 0 || state.pity > pityMax) return { kind: PROB_KIND.invalid }

  /** 明光只对角色、命定只对武器；给错了池别直接判非法 */
  if (seenMystic && pool !== "角色") return { kind: PROB_KIND.invalid }
  if (seenFate && pool !== "武器") return { kind: PROB_KIND.invalid }
  if (state.mystic !== undefined && (state.mystic < 0 || state.mystic > MYSTIC_MAX)) return { kind: PROB_KIND.invalid }
  if (state.fate !== undefined && (state.fate < 0 || state.fate > FATE_MAX)) return { kind: PROB_KIND.invalid }

  if (target !== undefined) {
    if (targetPool !== pool) return { kind: PROB_KIND.invalid }
    if (pool === "角色" && (target < 0 || target > TARGET_CONSTELLATION_MAX)) return { kind: PROB_KIND.invalid }
    if (pool === "武器" && (target < 1 || target > TARGET_REFINE_MAX)) return { kind: PROB_KIND.invalid }
  }

  return {
    kind: PROB_KIND.probability,
    pulls,
    pool,
    pity: state.pity,
    guaranteed: state.guaranteed,
    mystic: state.mystic,
    fate: state.fate,
    target,
  }
}

/** 把解析结果转成模型的 state */
export function stateOf(parsed) {
  const state = { pool: parsed.pool, pity: parsed.pity, guaranteed: parsed.guaranteed }
  if (parsed.pool === "角色") {
    /** 明光未知时不传 c，模型按长期分布加权 */
    if (parsed.mystic !== undefined) state.c = parsed.mystic
  } else {
    state.fate = parsed.fate ?? 0
  }
  return state
}

/** 门槛：10% / 25% / 50% / 75% / 90% */
export const THRESHOLDS = [10, 25, 50, 75, 90]

/** 百分比文案（一位小数，整数不带小数点） */
export const percentText = ratio => {
  const value = Math.round((Number(ratio) || 0) * 1000) / 10
  return Number.isInteger(value) ? `${value}%` : `${value.toFixed(1)}%`
}

/**
 * 份数 → 折算（角色未持有：k 份 = k−1 命；武器：k 份 = 精 k）
 */
export function tierText(pool, copies) {
  if (copies <= 0) return pool === "角色" ? "未获得" : "未获得"
  return pool === "角色" ? `${copies - 1} 命` : `精 ${copies}`
}

/**
 * 计算结果并组装成模板数据
 *
 * @param {{pulls: number, pool: string, pity: number, guaranteed: boolean,
 *   mystic?: number, fate?: number, target?: number}} parsed
 */
export function probabilityBoard(parsed) {
  const state = stateOf(parsed)
  const result = probability(parsed.pulls, state)
  const pool = parsed.pool

  /**
   * 每个命座（武器是精炼）一行，右列是「拿到它」的概率。
   *
   * 以前是「10% 门槛 → 最多几命」，会出现「2 命」在不同行重复、还和目标行撞车的歧义；
   * 直接按命座列，一行一个结论。
   */
  const maxLevel = pool === "角色" ? 6 : 5
  const rows = []
  for (let level = pool === "角色" ? 0 : 1; level <= maxLevel; level++) {
    const copies = pool === "角色" ? level + 1 : level
    const chance = copies < result.atLeast.length ? result.atLeast[copies] : 0
    const mark = parsed.target === level ? "（目标）" : ""
    rows.push({
      label: pool === "角色" ? `${level} 命${mark}` : `精 ${level}${mark}`,
      detail: "",
      value: percentText(chance),
    })
  }
  // 只有抽到角色的结果才扣除首份，因此期望扣减量是至少获得一次的概率。
  const expected = pool === "角色" ? result.average - result.atLeast[1] : result.average
  const average = Math.round(expected * 10) / 10
  rows.push({
    label: "平均",
    detail: "",
    value: pool === "角色" ? `${average} 命` : `精 ${average}`,
  })

  const parts = [`${parsed.pulls} 抽`, `${pool}池`]
  if (parsed.pity) parts.push(`已垫 ${parsed.pity} 抽`)
  if (pool === "武器" && parsed.fate === 1) parts.push("下一金必为定轨武器")
  else parts.push(parsed.guaranteed ? "下一金必为当期 UP" : "小保底")
  if (pool === "角色" && parsed.mystic !== undefined) parts.push(`明光档 ${parsed.mystic}`)
  if (pool === "武器") parts.push(`命定值 ${parsed.fate ?? 0}`)

  return {
    title: "抽卡概率",
    subtitle: parts.join(" · "),
    head: ["可获得", "概率"],
    rows,
    tip: pool === "角色"
      ? "估算，非游戏内保证。角色按未拥有计算，平均只计重复获得，超过 6 命仍计入。"
      : "估算，非游戏内保证。平均从第一把起算，超过精 5 仍计入。",
    dataVersion: "社区模型",
  }
}
