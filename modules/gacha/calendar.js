/**
 * 版本日历：从 miao 的 `resources/meta-gs/info/pool.js` 读出版本区间
 *
 * 只读、软依赖（设计文档 D8）：miao 不在场时返回 null，调用方回落到
 * 「表里最后一个版本按整版算」，不影响攒抽图本身。
 *
 * `poolDetail` 的日期是 `YYYY-MM-DD HH:mm:ss`（Asia/Shanghai，+08:00）。
 * 这里**不引 moment**，手工拼 `+08:00` 再 `Date.parse`，与 `components/time.js`
 * 的「全部按 +08:00 算」口径一致。
 */
import { pathToFileURL } from "node:url"
import path from "node:path"
import { botRoot } from "../../components/constants.js"
import { log } from "../../components/logger.js"

export const DAY_MS = 86_400_000

/** miao 的卡池文件（绝对路径） */
export const poolFile = () => path.join(botRoot(), "plugins", "miao-plugin", "resources", "meta-gs", "info", "pool.js")

/** `2026-11-24 18:00:00` → 时间戳（按 +08:00） */
export function parsePoolTime(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(String(text ?? "").trim())
  if (!m) return NaN
  return Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? "00"}+08:00`)
}

/** 把 `poolDetail` 规整成 `{version, half, from, to}` 数组（跳过坏数据） */
export function normalizePeriods(poolDetail) {
  if (!Array.isArray(poolDetail)) return []
  return poolDetail
    .map(item => ({
      version: String(item?.version ?? "").trim(),
      half: String(item?.half ?? "").trim(),
      from: parsePoolTime(item?.from),
      to: parsePoolTime(item?.to),
    }))
    .filter(item => item.version && Number.isFinite(item.from) && Number.isFinite(item.to))
    .sort((a, b) => a.from - b.from)
}

/**
 * 当前版本区间
 *
 * @param {{version:string, half:string, from:number, to:number}[]} periods
 * @param {number} now
 * @returns {{version:string, half:string, from:number, to:number}|null}
 */
export function pickCurrent(periods, now) {
  if (!Array.isArray(periods) || !periods.length) return null
  const covering = periods.find(item => now >= item.from && now <= item.to)
  if (covering) return covering
  /** 已经过了最后一条：仍取最后一条，剩余天数会算成 0 */
  const past = periods.filter(item => item.to < now).at(-1)
  if (past) return past
  /** 还没到第一条：取最先开始的那条 */
  return periods[0]
}

/** 当前版本还剩几天（向上取整，最少 0） */
export function remainingDays(period, now) {
  if (!period) return 0
  const left = Number(period.to) - Number(now)
  return left <= 0 ? 0 : Math.ceil(left / DAY_MS)
}

/**
 * 读 miao 的 `poolDetail`
 *
 * 失败一律返回 `[]`（软依赖，不抛错、不阻塞出图）。
 */
export async function loadPeriods(loader) {
  const load =
    loader ??
    (async () => {
      const file = poolFile()
      const mod = await import(pathToFileURL(file).href)
      return mod?.poolDetail ?? []
    })
  try {
    return normalizePeriods(await load())
  } catch (err) {
    log("warn", `[Together][gacha] 读不到版本日历：${String(err?.message ?? err)}`)
    return []
  }
}