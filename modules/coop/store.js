/**
 * 联机数据读写：`data/coop/<groupId>.json`
 *
 * 只做「读 → 交给状态机 → 写回」这一层，业务规则全在 `state.js`（纯函数）。
 * 原子写、坏文件重建、群级锁都来自 `components/json-file.js`（设计文档 §5.4）。
 */
import path from "node:path"
import { dataDir } from "../../components/config.js"
import { LIMITS } from "../../components/constants.js"
import { readJsonSafe, withLock, writeJsonAtomic } from "../../components/json-file.js"

export const COOP_SCHEMA = 1

/** 数据目录（测试时被 COMPASS_DATA_DIR 改到临时目录） */
export const coopDir = () => path.join(dataDir(), "coop")

export const coopFile = groupId => path.join(coopDir(), `${String(groupId)}.json`)

/** 空结构：新建或坏文件重建都用它 */
export const emptyCoop = groupId => ({
  schema: COOP_SCHEMA,
  group: String(groupId),
  nextId: 1,
  teams: [],
  recent: [],
  stats: {},
})

const shape = value =>
  Boolean(value) && typeof value === "object" && value.schema === COOP_SCHEMA && Array.isArray(value.teams)

/** 补齐可能缺失的字段（老数据 / 手改过的文件） */
function normalize(data, groupId) {
  const out = data && typeof data === "object" ? data : emptyCoop(groupId)
  out.schema = COOP_SCHEMA
  out.group = String(groupId)
  if (!Number.isInteger(out.nextId) || out.nextId < 1) out.nextId = 1
  if (!Array.isArray(out.teams)) out.teams = []
  if (!Array.isArray(out.recent)) out.recent = []
  if (!out.stats || typeof out.stats !== "object") out.stats = {}
  return out
}

/** 读本群数据（不存在给空结构，不落盘） */
export function readCoop(groupId) {
  return normalize(readJsonSafe(coopFile(groupId), () => emptyCoop(groupId), shape), groupId)
}

/** 写本群数据（原子写） */
export function writeCoop(groupId, data) {
  return writeJsonAtomic(coopFile(groupId), normalize(data, groupId))
}

/**
 * 在群级锁里做一次读改写
 *
 * 状态机是纯函数，所以这里的任务体永远是同一个形状：
 * `const { data, result } = action(read(), ...args)`，`result.changed` 决定要不要落盘。
 *
 * @returns {Promise<{ok: boolean, result?: any, reason?: string}>}
 *   `ok:false` 只表示**没抢到锁**（10s 超时），业务拒绝放在 `result` 里
 */
export async function mutateCoop(groupId, action, { waitMs = LIMITS.lockWaitMs } = {}) {
  const key = `coop:${String(groupId)}`
  return withLock(
    key,
    async () => {
      const before = readCoop(groupId)
      const { data, result } = await action(before)
      if (data && result?.changed) writeCoop(groupId, data)
      return { data, result }
    },
    { waitMs },
  )
}

/**
 * 扫所有群：`data/coop/*.json`
 *
 * sweep 要用。读不出来 / 坏文件由 `readJsonSafe` 自己处理，这里只负责列出群号。
 */
export async function listGroups() {
  const fs = await import("node:fs")
  try {
    return fs
      .readdirSync(coopDir())
      .filter(name => name.endsWith(".json"))
      .map(name => name.slice(0, -".json".length))
      .filter(name => /^\d+$/.test(name))
  } catch {
    return []
  }
}
