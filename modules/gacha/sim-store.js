/**
 * 十连状态：**Redis 优先**（与原插件一致）
 *
 * - key：`Yz:Together:gacha:<groupId>:<qq>`，14 天过期（与原插件同款 TTL）
 * - 值：`{ day, count, state: { 角色?: {...}, 武器?: {...}, 常驻?: {...} } }`
 * - `day` 不等于今天（04:00 换日）时，读出来就把 `count` 归零，保底状态保留
 *
 * Redis 不可用时回落到 `data/gacha/<gid>.json`（套件与无 Redis 的独立 checkout）。
 * 两条路的语义完全一致，调用方只认 `readTenState` / `mutateTenState`。
 */
import path from "node:path"
import { dataDir } from "../../components/config.js"
import { readJsonSafe, withLock, writeJsonAtomic } from "../../components/json-file.js"

export const SIM_SCHEMA = 1

/** Redis key 前缀与过期时间（照原插件 14 天） */
export const SIM_PREFIX = "Yz:Together:gacha"
export const SIM_TTL_SECONDS = 14 * 24 * 3600

export const tenKey = (gid, qq) => `${SIM_PREFIX}:${String(gid)}:${String(qq)}`

/** 回落用的群级文件（Redis 不在场时才用） */
export const simDir = () => path.join(dataDir(), "gacha")
export const simFile = gid => path.join(simDir(), `${String(gid)}.json`)
export const emptySim = gid => ({ schema: SIM_SCHEMA, group: String(gid), users: {} })

const shape = value => Boolean(value) && typeof value === "object" && value.schema === SIM_SCHEMA

/** Redis 客户端（框架注入的全局 `redis`） */
const redisOf = () => {
  const redis = globalThis.redis
  return redis && typeof redis.get === "function" && typeof redis.setEx === "function" ? redis : null
}

/** 换日点：上海时间 04:00（与游戏内一致） */
export function dayKey(now = Date.now()) {
  const shifted = new Date(now + 8 * 3_600_000 - 4 * 3_600_000)
  return shifted.toISOString().slice(0, 10)
}

/** 空用户：今天还没抽过 */
export const emptyUser = now => ({ count: 0, day: dayKey(now), state: {} })

/** 规整一个用户的状态（跨日清次数、补字段） */
export function normalizeUser(raw, now = Date.now()) {
  const out = raw && typeof raw === "object" ? { ...raw } : {}
  out.count = Number.isFinite(Number(out.count)) ? Math.max(0, Math.trunc(Number(out.count))) : 0
  out.state = out.state && typeof out.state === "object" ? out.state : {}
  const today = dayKey(now)
  /** 跨日只清次数，保底状态保留 */
  if (out.day !== today) {
    out.day = today
    out.count = 0
  }
  return out
}

/** 读文件回落里的某个人 */
function readFileUser(gid, qq, now) {
  const data = readJsonSafe(simFile(gid), () => emptySim(gid), shape)
  const users = data.users && typeof data.users === "object" ? data.users : {}
  return normalizeUser(users[String(qq)], now)
}

/** 写文件回落里的某个人（读改写，持群级锁） */
async function writeFileUser(gid, qq, value) {
  const result = await withLock(`gacha-sim:${gid}`, async () => {
    const data = readJsonSafe(simFile(gid), () => emptySim(gid), shape)
    data.schema = SIM_SCHEMA
    data.group = String(gid)
    data.users = data.users && typeof data.users === "object" ? data.users : {}
    data.users[String(qq)] = value
    writeJsonAtomic(simFile(String(gid)), data)
    return value
  })
  return result?.ok ? result.value : null
}

/**
 * 读某人今天的状态
 *
 * Redis 有就用 Redis，读不到再试文件；两边都没有就返回空状态。
 */
export async function readTenState(gid, qq, now = Date.now()) {
  const id = String(gid ?? "").trim()
  const user = String(qq ?? "").trim()
  if (!id || !user) return emptyUser(now)

  const redis = redisOf()
  if (redis) {
    try {
      const raw = await redis.get(tenKey(id, user))
      if (raw) return normalizeUser(typeof raw === "string" ? JSON.parse(raw) : raw, now)
    } catch {
      /** Redis 读失败就退到文件 */
    }
  }
  return readFileUser(id, user, now)
}

/** 写回（Redis 14 天过期；不在场时写文件） */
export async function writeTenState(gid, qq, value, now = Date.now()) {
  const id = String(gid ?? "").trim()
  const user = String(qq ?? "").trim()
  if (!id || !user) return null
  const data = normalizeUser(value, now)

  const redis = redisOf()
  if (redis) {
    try {
      await redis.setEx(tenKey(id, user), SIM_TTL_SECONDS, JSON.stringify(data))
      return data
    } catch {
      /** Redis 写失败也退到文件，别把这次改动丢了 */
    }
  }
  return writeFileUser(id, user, data)
}

/**
 * 读 → 改 → 写
 *
 * 同一个人连发两条时，Redis 单键读写足够；文件回落走群级锁。
 * 失败返回 `null`（调用方按「这次没改」处理）。
 */
export async function mutateTenState(gid, qq, task, now = Date.now()) {
  const current = await readTenState(gid, qq, now)
  const next = await task({ ...current, state: { ...current.state } })
  return writeTenState(gid, qq, next ?? current, now)
}

/**
 * 某人今天还能抽几次
 *
 * `daily = 0` 表示不限；**没有主人豁免** —— 三种池共用同一个计数。
 */
export function remainingOf(user, daily) {
  const limit = Math.max(0, Number(daily) || 0)
  if (limit === 0) return Infinity
  return Math.max(0, limit - (Number(user?.count) || 0))
}

/** 某人某池的保底状态（首次抽时建） */
export function stateOf(state, pool) {
  const saved = state?.[pool]
  if (saved && typeof saved === "object") return { ...saved, pool }
  return pool === "常驻"
    ? { pool, pity: 0, pity4: 0 }
    : pool === "武器"
      ? { pool, pity: 0, pity4: 0, fate: 0, guaranteed: false }
      : { pool, pity: 0, pity4: 0, c: 0, guaranteed: false }
}