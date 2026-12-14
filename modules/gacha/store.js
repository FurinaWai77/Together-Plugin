/**
 * 抽卡用户预设：`data/gacha/users/<qq>.json`
 *
 * 只存两段：`pink`（粉球四项）与 `save`（攒抽设置）。按 QQ 存、**跨群通用**
 * ——攒抽与粉球都是个人账，与群无关（设计文档 §七.4）。
 *
 * 出厂默认不落盘：文件不存在时返回 `defaultGacha()` 的副本，暂时不可读时中止，
 * 只有真正改过才写盘，避免每个用过的号都留一个空文件。
 */
import path from "node:path"
import { dataDir } from "../../components/config.js"
import { readJsonSafe, withLock, writeJsonAtomic } from "../../components/json-file.js"
import { PINK_FIELDS } from "./parse.js"

export const GACHA_SCHEMA = 1

/** 用户预设目录（测试时被 COMPASS_DATA_DIR 改到临时目录） */
export const gachaDir = () => path.join(dataDir(), "gacha", "users")

export const userFile = qq => path.join(gachaDir(), `${String(qq)}.json`)

/** 出厂预设：粉球四项为 0，攒抽用表里的默认值 */
export const defaultGacha = () => ({
  schema: GACHA_SCHEMA,
  pink: { 粉球: 0, 原石: 0, 结晶: 0, 星辉: 0, updatedAt: 0 },
  save: {
    跨度: 3,
    /** 字段名沿用「首充已氪」，对用户展示时叫「已买」 */
    首充已氪: [],
    激励: {
      看播: { 开: false, 天数: 5 },
      直播: { 开: false, 天数: 20 },
    },
    updatedAt: 0,
  },
})

const shape = value => Boolean(value) && typeof value === "object" && value.schema === GACHA_SCHEMA

/** 补齐缺失字段（老数据 / 手改过的文件） */
function normalize(data) {
  const out = data && typeof data === "object" ? data : defaultGacha()
  const base = defaultGacha()
  out.schema = GACHA_SCHEMA

  const pink = out.pink && typeof out.pink === "object" ? out.pink : {}
  out.pink = { ...base.pink }
  for (const field of PINK_FIELDS) {
    out.pink[field] = Number.isFinite(Number(pink[field])) ? Math.max(0, Math.trunc(Number(pink[field]))) : 0
  }
  out.pink.updatedAt = Number(pink.updatedAt) || 0

  const save = out.save && typeof out.save === "object" ? out.save : {}
  out.save = { ...base.save, ...save }
  out.save.跨度 = [1, 2, 3].includes(Number(save.跨度)) ? Number(save.跨度) : base.save.跨度
  out.save.首充已氪 = Array.isArray(save.首充已氪) ? save.首充已氪.filter(n => Number.isFinite(Number(n))).map(Number) : []
  const incentive = save.激励 && typeof save.激励 === "object" ? save.激励 : {}
  out.save.激励 = {
    看播: { ...base.save.激励.看播, ...(incentive.看播 ?? {}) },
    直播: { ...base.save.激励.直播, ...(incentive.直播 ?? {}) },
  }
  for (const track of ["看播", "直播"]) {
    const item = out.save.激励[track]
    item.开 = Boolean(item.开)
    item.天数 = Math.min(40, Math.max(0, Math.trunc(Number(item.天数) || 0)))
  }
  out.save.updatedAt = Number(save.updatedAt) || 0
  return out
}

/** 读一个用户的预设；没有文件时返回出厂值（不写盘） */
export function readUser(qq) {
  const id = String(qq ?? "").trim()
  if (!id) return defaultGacha()
  return normalize(readJsonSafe(userFile(id), defaultGacha, shape, { throwOnReadError: true }))
}

export function writeUser(qq, data) {
  return writeJsonAtomic(userFile(String(qq)), normalize(data))
}

/**
 * 读 → 改 → 写，全程持用户级锁
 *
 * 同一个人连发两条命令时，避免后一条用旧快照覆盖前一条（设计文档 §七.4）。
 * 返回的是任务体自己的返回值；没抢到锁或任务抛错时返回 `null`（调用方按「这次没改」处理）。
 */
export async function mutateUser(qq, task) {
  const id = String(qq ?? "").trim()
  if (!id) return null
  const result = await withLock(`gacha:${id}`, async () => {
    const data = readUser(id)
    const value = await task(data)
    return writeUser(id, data) ? value : null
  })
  return result?.ok ? result.value : null
}
