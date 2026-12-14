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
    .filter(item => item.version && Number.isFinite(item.from) && Number.isFinite(item.to) && item.from <= item.to)
    .sort((a, b) => a.from - b.from)
}

/**
 * 当前版本区间
 *
 * @param {{version:string, half:string, from:number, to:number}[]} periods
 * @param {number} now
 * @returns {{version:string, from:number, to:number}|null}
 */
export function pickCurrent(periods, now) {
  if (!Array.isArray(periods) || !periods.length) return null
  const covering = periods.find(item => now >= item.from && now <= item.to)
  if (!covering) return null
  // miao 按卡池分上下半，攒抽表按整个版本计算。
  const rows = periods.filter(item => item.version === covering.version)
  return {
    version: covering.version,
    from: Math.min(...rows.map(row => row.from)),
    to: Math.max(...rows.map(row => row.to)),
  }
}

/** 上海时间 04:00 换日，相对 UTC 偏移 8 小时再扣 4 小时。 */
const gameDay = timestamp => Math.floor((timestamp + 4 * 3_600_000) / DAY_MS)

/** 当前游戏日和截止日都有日常可领，同一天只算一次。 */
export function remainingDays(period, now) {
  if (!period || now > period.to) return 0
  return gameDay(period.to) - gameDay(now) + 1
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
    log("warn", `[Compass][gacha] 读不到版本日历：${String(err?.message ?? err)}`)
    return []
  }
}