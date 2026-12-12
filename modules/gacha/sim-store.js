/**
 * 十连的群级数据：`data/gacha/<groupId>.json`
 *
 * 存「当天已抽几次」与每个人在各池的保底状态（设计文档 §五.4）。
 * 与用户预设（`data/gacha/users/<qq>.json`）分开：次数按群隔离，预设按人跨群。
 */
import path from "node:path"
import { dataDir } from "../../components/config.js"
import { readJsonSafe, withLock, writeJsonAtomic } from "../../components/json-file.js"

export const SIM_SCHEMA = 1

export const simDir = () => path.join(dataDir(), "gacha")

export const simFile = gid => path.join(simDir(), `${String(gid)}.json`)

export const emptySim = gid => ({ schema: SIM_SCHEMA, group: String(gid), day: "", users: {} })

const shape = value => Boolean(value) && typeof value === "object" && value.schema === SIM_SCHEMA

/** 换日点：上海时间 04:00（与游戏内一致） */
export function dayKey(now = Date.now()) {
  const shifted = new Date(now + 8 * 3_600_000 - 4 * 3_600_000)
  return shifted.toISOString().slice(0, 10)
}

function normalize(data, gid, now) {
  const out = data && typeof data === "object" ? data : emptySim(gid)
  out.schema = SIM_SCHEMA
  out.group = String(gid)
  out.day = typeof out.day === "string" ? out.day : ""
  out.users = out.users && typeof out.users === "object" ? out.users : {}
  /** 跨日了就把次数清零，但**保留**保底状态 */
  const today = dayKey(now)
  if (out.day !== today) {
    out.day = today
    for (const user of Object.values(out.users)) if (user && typeof user === "object") user.count = 0
  }
  return out
}

export function readSim(gid, now = Date.now()) {
  const id = String(gid ?? "").trim()
  if (!id) return emptySim("")
  return normalize(readJsonSafe(simFile(id), () => emptySim(id), shape), id, now)
}

export function writeSim(gid, data) {
  return writeJsonAtomic(simFile(String(gid)), data)
}

/** 读 → 改 → 写，全程持群级锁 */
export async function mutateSim(gid, task, now = Date.now()) {
  const id = String(gid ?? "").trim()
  if (!id) return null
  const result = await withLock(`gacha-sim:${id}`, async () => {
    const data = normalize(readJsonSafe(simFile(id), () => emptySim(id), shape), id, now)
    const value = await task(data)
    writeSim(id, data)
    return value
  })
  return result?.ok ? result.value : null
}

/**
 * 某人今天还能抽几次
 *
 * `daily = 0` 表示不限；主人豁免（`isMaster`）。
 */
export function remainingOf(user, daily, isMaster) {
  if (isMaster) return Infinity
  const limit = Math.max(0, Number(daily) || 0)
  if (limit === 0) return Infinity
  return Math.max(0, limit - (Number(user?.count) || 0))
}

/** 某人某池的保底状态（首次抽时建） */
export function stateOf(user, pool) {
  const saved = user?.state?.[pool]
  if (saved && typeof saved === "object") return { ...saved, pool }
  return pool === "武器"
    ? { pool, pity: 0, pity4: 0, fate: 0, guaranteed: false }
    : { pool, pity: 0, pity4: 0, c: 0, guaranteed: false }
}