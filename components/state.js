/**
 * 群级模块开关：data/state.json
 *
 * 只记「显式切换过」的群；没出现过的群按配置默认值算（见 components/config.js 的 moduleEnabled）。
 * 这样改一次全局配置就能影响所有没单独关过的群。
 */
import fs from "node:fs"
import path from "node:path"
import { dataDir } from "./config.js"
import { readJsonSafe, writeJsonAtomic } from "./json-file.js"

export const STATE_SCHEMA = 1

const defaultStatePath = () => path.join(dataDir(), "state.json")

/** 测试用环境变量改落点（只在开闸时生效，见 test/env.mjs） */
export const statePath = () =>
  String(process.env.COMPASS_STATE_FILE ?? "").trim() || defaultStatePath()

export const emptyState = () => ({ schema: STATE_SCHEMA, groups: {} })

const shape = value => Boolean(value) && typeof value === "object" && value.schema === STATE_SCHEMA

export function readState() {
  const state = readJsonSafe(statePath(), emptyState, shape)
  if (!state.groups || typeof state.groups !== "object") state.groups = {}
  return state
}

export function writeState(state) {
  return writeJsonAtomic(statePath(), { ...state, schema: STATE_SCHEMA })
}

/** 群级开关的显式值；没切换过返回 undefined */
export function explicitFlag(state, groupId, module) {
  const value = state?.groups?.[String(groupId)]?.[module]
  return typeof value === "boolean" ? value : undefined
}

/** 切换并落盘，返回切换后的值 */
export function toggle(state, groupId, module, fallback) {
  const gid = String(groupId)
  const current = explicitFlag(state, gid, module) ?? Boolean(fallback)
  const next = !current
  state.groups[gid] = { ...(state.groups[gid] ?? {}), [module]: next }
  writeState(state)
  return next
}

/** 让「数据目录」在首次运行时存在（index.js 启动时调一次） */
export function ensureDataDir() {
  fs.mkdirSync(dataDir(), { recursive: true })
}
