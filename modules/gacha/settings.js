/**
 * `#攒抽设置` 的参数解析与落地（纯函数）
 *
 * 无参数 = 看明细；带参数 = 改设置。口径见设计文档 §六：
 *
 *   `#攒抽设置 首充 已氪 6480`      扣掉已氪档位（可并列多档）
 *   `#攒抽设置 首充 重置`           清空已氪（周年庆用）
 *   `#攒抽设置 激励 开 看播 5`      开一条轨并设天数
 *   `#攒抽设置 激励 关 直播`        关一条轨
 *   `#攒抽设置 跨度 2`              版本列数 1–3
 *   `#攒抽设置 重置`                全部回出厂
 *
 * 非法输入返回 `invalid`，调用方静默（不回复）。
 */
import { FIRST_CHARGE, LIVE_MIN_DAYS, MAX_INCENTIVE_DAYS, MAX_SPAN } from "./rules.js"
import { defaultGacha } from "./store.js"

export const SETTING_KIND = {
  none: "none",
  show: "show",
  invalid: "invalid",
  apply: "apply",
}

const TRACKS = ["看播", "直播"]
const AMOUNTS = new Set(FIRST_CHARGE.map(item => item.amount))
const decimal = token => /^\d+$/.test(token) ? Number(token) : NaN

/**
 * @param {string} msg 完整消息
 * @returns {{kind: string, patch?: object}}
 */
export function parseSettingsMessage(msg) {
  const text = String(msg ?? "").trim()
  if (!text.startsWith("#")) return { kind: SETTING_KIND.none }
  const m = /^#攒抽设置(?:\s+([\s\S]*))?$/.exec(text)
  if (!m) return { kind: SETTING_KIND.none }

  const rest = (m[1] ?? "").trim()
  if (!rest) return { kind: SETTING_KIND.show }

  const tokens = rest.split(/\s+/).filter(Boolean)

  /** 首充 已氪 <面额…> / 首充 重置 */
  if (tokens[0] === "首充") {
    if (tokens[1] === "重置" && tokens.length === 2) {
      return { kind: SETTING_KIND.apply, patch: { 首充: { reset: true } } }
    }
    /** 给普通用户看的是「已买」，老写法「已氪」也继续认 */
    if (!["已买", "已氪"].includes(tokens[1]) || tokens.length < 3) return { kind: SETTING_KIND.invalid }
    const amounts = tokens.slice(2).map(decimal)
    if (amounts.some(n => !AMOUNTS.has(n))) return { kind: SETTING_KIND.invalid }
    if (new Set(amounts).size !== amounts.length) return { kind: SETTING_KIND.invalid }
    return { kind: SETTING_KIND.apply, patch: { 首充: { 已氪: amounts } } }
  }

  /** 激励 开/关 <看播|直播> [天数] */
  if (tokens[0] === "激励") {
    const action = tokens[1]
    const track = tokens[2]
    if (!TRACKS.includes(track)) return { kind: SETTING_KIND.invalid }
    if (action === "关" && tokens.length === 3) {
      return { kind: SETTING_KIND.apply, patch: { 激励: { track, 开: false } } }
    }
    if (action === "开") {
      const days = tokens.length === 3 ? undefined : decimal(tokens[3])
      if (tokens.length > 4) return { kind: SETTING_KIND.invalid }
      if (days !== undefined && (!Number.isInteger(days) || days < 0 || days > MAX_INCENTIVE_DAYS)) {
        return { kind: SETTING_KIND.invalid }
      }
      return { kind: SETTING_KIND.apply, patch: { 激励: { track, 开: true, 天数: days } } }
    }
    return { kind: SETTING_KIND.invalid }
  }

  /** 跨度 1–3 */
  if (tokens[0] === "跨度") {
    const span = decimal(tokens[1])
    if (tokens.length !== 2 || !Number.isInteger(span) || span < 1 || span > MAX_SPAN) {
      return { kind: SETTING_KIND.invalid }
    }
    return { kind: SETTING_KIND.apply, patch: { 跨度: span } }
  }

  /** 全部回出厂 */
  if (tokens.length === 1 && tokens[0] === "重置") {
    return { kind: SETTING_KIND.apply, patch: { reset: true } }
  }

  return { kind: SETTING_KIND.invalid }
}

/**
 * 把 patch 落到 save 上（不改入参）
 *
 * @param {object} save 现有的 `save` 段
 * @param {object} patch `parseSettingsMessage` 给出的 patch
 */
export function applySettings(save, patch) {
  const base = defaultGacha().save
  if (patch?.reset) return { ...structuredClone(base) }

  const out = structuredClone(save ?? base)
  out.跨度 = [1, 2, 3].includes(Number(out.跨度)) ? Number(out.跨度) : base.跨度
  out.首充已氪 = Array.isArray(out.首充已氪) ? out.首充已氪 : []
  out.激励 = { ...base.激励, ...(out.激励 ?? {}) }

  if (patch?.跨度) out.跨度 = patch.跨度
  if (patch?.首充?.reset) out.首充已氪 = []
  if (Array.isArray(patch?.首充?.已氪)) {
    /** 并列多档时追加，不覆盖之前扣过的 */
    out.首充已氪 = [...new Set([...out.首充已氪, ...patch.首充.已氪])].sort((a, b) => a - b)
  }
  if (patch?.激励) {
    const { track, 开, 天数 } = patch.激励
    const current = out.激励[track] ?? base.激励[track]
    /** 直播轨开启后至少 5 天：不写天数默认 5，写少了也抬到 5 */
    const floor = track === "直播" ? LIVE_MIN_DAYS : 0
    const nextDays = 天数 === undefined ? Math.max(floor, current.天数 ?? floor) : Math.max(floor, 天数)
    out.激励[track] = { 开: Boolean(开), 天数: 开 ? nextDays : 天数 === undefined ? current.天数 : nextDays }
  }

  out.updatedAt = Date.now()
  return out
}

/** 设置页顶部那几行摘要 */
export function settingsSummary(save) {
  const trackName = { 看播: "看直播打卡", 直播: "每日开播任务" }
  const items = [
    { label: "显示版本数", value: `${save.跨度} 个` },
    {
      label: "首充双倍",
      value: save.首充已氪.length ? `已购买 ${save.首充已氪.join(" / ")} 档` : "六个档位均未购买",
    },
  ]
  for (const track of TRACKS) {
    const pref = save.激励[track]
    items.push({ label: trackName[track] ?? track, value: pref.开 ? `开启，${pref.天数} 天` : "关闭" })
  }
  return items
}