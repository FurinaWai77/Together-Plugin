/**
 * 三层配置
 *
 *   config/config.yaml        运行时（gitignore），锅巴或手改都写这一份
 *   config/config.yaml.example 参考值（入库），运行时文件缺失时退到这里
 *   代码里的 DEFAULTS        最后兜底，任一键缺失都从这里补
 *
 * 读取**不做缓存整份**：业务层每次 `loadConfig()` 拿新对象，改完下一轮就生效；
 * 只有 `config` 这个导出是给热重载与锅巴用的可变快照（`reloadConfig()` 原地改写）。
 */
import fs from "node:fs"
import path from "node:path"
import YAML from "yaml"
import { log } from "./logger.js"

export const pluginRoot = path.resolve(import.meta.dirname, "..")
export const configDir = path.join(pluginRoot, "config")
export const configPath = path.join(configDir, "config.yaml")
export const examplePath = path.join(configDir, "config.yaml.example")
export const defSetPath = path.join(pluginRoot, "defSet", "config.yaml")

/**
 * 数据目录
 *
 * 做成函数而不是常量：套件要把 `data/` 指到临时目录，
 * 而常量在模块求值时就定死了，改环境变量也来不及。
 */
export const dataDir = () => {
  const override = String(process.env.TOGETHER_DATA_DIR ?? "").trim()
  return override && testPathsAllowed() ? path.resolve(override) : path.join(pluginRoot, "data")
}

/** 允许测试用环境变量换一份配置（只在 testPathsAllowed() 时才认） */
export const resolveConfigPath = () => {
  const override = String(process.env.TOGETHER_CONFIG ?? "").trim()
  return override && testPathsAllowed() ? path.resolve(override) : configPath
}

/**
 * 默认值：与 defSet/config.yaml 的注释一一对应
 *
 * 数值范围写在这里也写在锅巴 schema 里，两边必须一致（test/config.test.mjs 会比对）。
 */
export const DEFAULTS = {
  coop: {
    enabled: true,
    capacity: 4,
    maxTeams: 5,
    ttlMinutes: 120,
    goalMaxLength: 12,
    scheduleMaxDays: 7,
    remindBeforeMinutes: 10,
    notifyAtStart: true,
    showUid: true,
  },
  route: {
    enabled: true,
  },
  gacha: {
    enabled: true,
    simDaily: 5,
  },

}

/**
 * 数值型字段的范围（schema 与校验共用）
 *
 * 只列 int 字段；bool 字段没有范围。
 */
export const FIELD_RANGES = {
  "coop.capacity": { min: 2, max: 4, step: 1 },
  "coop.maxTeams": { min: 1, max: 10, step: 1 },
  "coop.ttlMinutes": { min: 30, max: 720, step: 1 },
  "coop.goalMaxLength": { min: 4, max: 20, step: 1 },
  "coop.scheduleMaxDays": { min: 1, max: 30, step: 1 },
  "coop.remindBeforeMinutes": { min: 0, max: 120, step: 1 },
  "gacha.simDaily": { min: 0, max: 20, step: 1 },
}

/** 全部配置字段（点分路径，顺序即锅巴面板顺序） */
export const CONFIG_FIELDS = Object.entries(DEFAULTS).flatMap(([group, values]) =>
  Object.keys(values).map(k => `${group}.${k}`),
)

/** 字段 → defSet 模板里的变量名（点换下划线） */
export const fieldToVar = field => String(field).replace(/\./g, "_")

/** 按点分路径取值 */
export function readField(src, field) {
  let cur = src
  for (const seg of String(field).split(".")) {
    if (cur === null || cur === undefined) return undefined
    cur = cur[seg]
  }
  return cur
}

/** 按点分路径写值（只在 merge 与测试里用，运行时配置不改） */
export function writeField(dst, field, value) {
  const segs = String(field).split(".")
  let cur = dst
  for (const seg of segs.slice(0, -1)) {
    if (!isPlainObject(cur[seg])) cur[seg] = {}
    cur = cur[seg]
  }
  cur[segs[segs.length - 1]] = value
  return dst
}

const isPlainObject = v => Boolean(v) && typeof v === "object" && !Array.isArray(v)

/** 深合并：只递归普通对象，`undefined` / `null` 视为「没写」跳过 */
export function merge(base, override) {
  const out = Array.isArray(base) ? [...base] : { ...base }
  for (const [k, v] of Object.entries(override ?? {})) {
    if (v === undefined || v === null) continue
    out[k] = isPlainObject(v) && isPlainObject(base?.[k]) ? merge(base[k], v) : v
  }
  return out
}

/** 把值收进合法范围；非法值退回默认值并记一条 warn */
export function normalizeValue(field, value, fallback) {
  const range = FIELD_RANGES[field]
  if (range) {
    const n = Number(value)
    if (!Number.isFinite(n)) return { value: fallback, bad: true }
    const int = Math.round(n)
    if (int < range.min || int > range.max) return { value: fallback, bad: true }
    return { value: int, bad: false }
  }
  if (typeof fallback === "boolean") {
    if (typeof value === "boolean") return { value, bad: false }
    /** 手改 YAML 常写成 "true" / "1" 这类字符串 */
    const s = String(value ?? "").trim().toLowerCase()
    if (s === "true" || s === "1" || s === "yes" || s === "on") return { value: true, bad: false }
    if (s === "false" || s === "0" || s === "no" || s === "off") return { value: false, bad: false }
    return { value: fallback, bad: true }
  }
  return { value, bad: false }
}

/**
 * 校验并归一化整份配置
 *
 * 坏值一律回默认值而不是抛错：配置写坏时机器人还要能起来，
 * 面板上能看出「为什么和我写的不一样」就够了（warn 里带字段名与坏值）。
 */
export function validate(config) {
  const out = merge(DEFAULTS, config)
  const bad = []
  for (const field of CONFIG_FIELDS) {
    const fallback = readField(DEFAULTS, field)
    const current = readField(out, field)
    const { value, bad: isBad } = normalizeValue(field, current, fallback)
    writeField(out, field, value)
    if (isBad) bad.push({ field, value: current, fallback })
  }
  if (bad.length)
    log(
      "warn",
      `[Together] 配置里有 ${bad.length} 个值不合法，已退回默认：` +
        bad.map(b => `${b.field}=${JSON.stringify(b.value)}→${JSON.stringify(b.fallback)}`).join("、"),
    )
  return out
}

/** 允许测试把配置与数据指到临时目录（只在显式开闸时生效） */
export const testPathsAllowed = () =>
  /^(1|true|yes|on)$/i.test(String(process.env.TOGETHER_TEST_PATHS ?? "").trim())

function readYaml(file) {
  return YAML.parse(fs.readFileSync(file, "utf8")) ?? {}
}

/**
 * 首次运行：example → config.yaml（已存在不覆盖）
 *
 * 目标路径走 `resolveConfigPath()`：套件把配置指到临时目录时，
 * 这里也必须跟着走，否则跑一次套件就在仓库里凭空造出一份 config.yaml。
 */
export function ensureConfig() {
  const target = resolveConfigPath()
  if (fs.existsSync(target) || !fs.existsSync(examplePath)) return false
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.copyFileSync(examplePath, target)
  log("info", `[Together] 已从 config.yaml.example 生成 ${path.basename(target)}`)
  return true
}

/** 三层兜底读：运行时 → 参考 → 代码默认值 */
export function loadConfig() {
  const file = resolveConfigPath()
  let user = {}
  let source = file
  try {
    if (fs.existsSync(file)) user = readYaml(file)
    else if (fs.existsSync(examplePath)) {
      user = readYaml(examplePath)
      source = examplePath
    }
  } catch (err) {
    log("error", `[Together] 读取配置失败（${file}）：${String(err?.message ?? err).split("\n")[0]}`)
    user = {}
  }
  const config = validate(user)
  Object.defineProperty(config, "_source", { value: source, enumerable: false })
  return config
}

/** 当前生效的配置快照（热重载与锅巴原地改写这一份） */
export const config = loadConfig()

/**
 * 读配置并带回错误信息（锅巴面板要能提示「你的文件读不出来」）
 *
 * 与 `loadConfig()` 的区别：这里**不吞异常**，坏在哪一句都留着给面板显示，
 * 但返回值仍然是「能用的配置」（三层兜底），面板不会因为配置写坏而白屏。
 */
export function readCurrentConfigWithStatus(file = resolveConfigPath()) {
  let user = {}
  let error = ""
  let source = file
  try {
    if (fs.existsSync(file)) user = readYaml(file)
    else if (fs.existsSync(examplePath)) {
      user = readYaml(examplePath)
      source = examplePath
      error = `配置文件 ${path.basename(file)} 不存在`
    } else error = `配置文件 ${path.basename(file)} 与参考文件都不存在`
  } catch (err) {
    /** 只留第一行：yaml 的报错后面会跟一大段源码片段，面板里放不下 */
    error = String(err?.message ?? err).split("\n")[0]
    user = {}
  }
  return { config: validate(user), error, file, source }
}

/**
 * 值 → YAML 字面量
 *
 * 字符串一律 `JSON.stringify`：目标里可能有冒号、井号、引号，
 * 裸拼出来的 YAML 不是被截断就是解析成别的东西（§12.4 第 1 条）。
 */
export function yamlValue(value) {
  if (typeof value === "boolean") return String(value)
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : '""'
  if (value === null || value === undefined) return '""'
  if (typeof value === "string") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(yamlValue).join(", ")}]`
  if (isPlainObject(value))
    return `{${Object.entries(value)
      .map(([k, v]) => `${k}: ${yamlValue(v)}`)
      .join(", ")}}`
  return JSON.stringify(String(value))
}

/**
 * 用 defSet 模板渲染出完整配置文本
 *
 * 模板里的 `${coop_enabled}` 这类占位符逐个替换；`values` 里没有的字段
 * 沿用**当前文件**的值（表单没提交的键不能被抹成默认值，§12.4 第 4 条）。
 */
export function renderDefSet(values = {}, template = fs.readFileSync(defSetPath, "utf8")) {
  const current = readCurrentConfigWithStatus().config
  let out = template
  for (const field of CONFIG_FIELDS) {
    const value = field in values ? values[field] : readField(current, field)
    out = out.replace(new RegExp(`\\$\\{${fieldToVar(field)}\\}`, "g"), yamlValue(value))
  }
  return out
}

export function reloadConfig() {
  const next = loadConfig()
  for (const k of Object.keys(config)) if (!(k in next)) delete config[k]
  Object.assign(config, next)
  return config
}

/** 群级模块开关（state.json）只存显式切换过的群，未出现的按配置默认值 */
export function moduleEnabled(state, groupId, module) {
  const explicit = state?.groups?.[String(groupId)]?.[module]
  if (typeof explicit === "boolean") return explicit
  return Boolean(readField(config, `${module}.enabled`))
}
