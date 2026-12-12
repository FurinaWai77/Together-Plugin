/**
 * 配置三层：defSet 模板、参考值、代码默认值三者必须一致
 *
 * 这是「改一处忘另一处」的守门套件：新增一个配置项却忘了写进 defSet 或 example，
 * 这里立刻红。
 */
import "./env.mjs"
import fs from "node:fs"
import path from "node:path"
import YAML from "yaml"
import {
  CONFIG_FIELDS,
  DEFAULTS,
  FIELD_RANGES,
  config,
  defSetPath,
  ensureConfig,
  examplePath,
  fieldToVar,
  loadConfig,
  merge,
  moduleEnabled,
  normalizeValue,
  readCurrentConfigWithStatus,
  readField,
  reloadConfig,
  renderDefSet,
  resolveConfigPath,
  validate,
  writeField,
  yamlValue,
} from "../components/config.js"
import { createChecker, must, pluginRoot, same } from "./_helper.mjs"

const { check, finish } = createChecker("配置三层")

const example = YAML.parse(fs.readFileSync(examplePath, "utf8"))
const defSetText = fs.readFileSync(defSetPath, "utf8")

check("参考配置能解析", () => must(example && typeof example === "object", "config.yaml.example 解析结果不是对象"))

check("参考配置的键与 DEFAULTS 完全一致（多一个少一个都算错）", () => {
  const flat = src => CONFIG_FIELDS.filter(f => readField(src, f) !== undefined)
  const missing = CONFIG_FIELDS.filter(f => readField(example, f) === undefined)
  const extra = []
  for (const [group, values] of Object.entries(example ?? {}))
    for (const key of Object.keys(values ?? {})) {
      const field = `${group}.${key}`
      if (!CONFIG_FIELDS.includes(field)) extra.push(field)
    }
  must(missing.length === 0, `config.yaml.example 缺字段：${missing.join("、")}`)
  must(extra.length === 0, `config.yaml.example 多出字段：${extra.join("、")}`)
  must(flat(example).length === CONFIG_FIELDS.length, "字段数与 CONFIG_FIELDS 对不上")
})

check("参考配置的值与 DEFAULTS 一致（值也要同步，不只是键）", () => {
  const diff = CONFIG_FIELDS.filter(f => !same(readField(example, f), readField(DEFAULTS, f)))
  must(diff.length === 0, `这些字段的参考值与默认值不同：${diff.map(f => `${f}(${JSON.stringify(readField(example, f))} vs ${JSON.stringify(readField(DEFAULTS, f))})`).join("、")}`)
})

check("defSet 模板里每个字段都有 ${变量} 占位符", () => {
  const missing = CONFIG_FIELDS.filter(f => !defSetText.includes(`\${${fieldToVar(f)}}`))
  must(missing.length === 0, `defSet/config.yaml 缺占位符：${missing.map(fieldToVar).join("、")}`)
})

check("defSet 模板里没有多余的占位符（写了但代码里没有这个字段）", () => {
  const vars = [...defSetText.matchAll(/\$\{([a-zA-Z0-9_]+)\}/g)].map(m => m[1])
  const known = new Set(CONFIG_FIELDS.map(fieldToVar))
  const unknown = vars.filter(v => !known.has(v))
  must(unknown.length === 0, `defSet 里有代码不认识的占位符：${unknown.join("、")}`)
})

check("defSet 渲染后能解析回 YAML，且值原样往返", () => {
  const text = renderDefSet({}, defSetText)
  must(!text.includes("${"), "渲染后还有没替换掉的占位符")
  const parsed = YAML.parse(text)
  const diff = CONFIG_FIELDS.filter(f => !same(readField(parsed, f), readField(DEFAULTS, f)))
  must(diff.length === 0, `渲染结果与默认值不同：${diff.join("、")}`)
})

check("renderDefSet 用传入的值覆盖模板（而不是永远回默认值）", () => {
  const text = renderDefSet({ "coop.capacity": 2, "coop.maxTeams": 9 }, defSetText)
  const parsed = YAML.parse(text)
  must(parsed.coop.capacity === 2, `coop.capacity 应为 2，实际 ${parsed.coop.capacity}`)
  must(parsed.coop.maxTeams === 9, `coop.maxTeams 应为 9，实际 ${parsed.coop.maxTeams}`)
})

check("yamlValue 会把危险字符包成合法 YAML", () => {
  const cases = [
    ["a: b", "a: b"],
    ["#井号开头", "#井号开头"],
    ['带"引号', '带"引号'],
    ["反斜杠\\n", "反斜杠\\n"],
    ["", ""],
    ["true", "true"],
    ["123", "123"],
  ]
  for (const [input, expected] of cases) {
    const literal = yamlValue(input)
    const back = YAML.parse(`k: ${literal}`)
    must(back.k === expected, `yamlValue(${JSON.stringify(input)}) → ${literal} → ${JSON.stringify(back.k)}，应为 ${JSON.stringify(expected)}`)
  }
  must(yamlValue(true) === "true", "布尔值不该加引号")
  must(yamlValue(7) === "7", "数字不该加引号")
  must(yamlValue(null) === '""', "null 要写成空串")
})

check("数值范围能挡住越界值并退回默认", () => {
  for (const [field, range] of Object.entries(FIELD_RANGES)) {
    const fallback = readField(DEFAULTS, field)
    must(normalizeValue(field, range.min - 1, fallback).bad, `${field} 低于下限 ${range.min} 应判为坏值`)
    must(normalizeValue(field, range.max + 1, fallback).bad, `${field} 高于上限 ${range.max} 应判为坏值`)
    must(normalizeValue(field, range.min, fallback).value === range.min, `${field} 取下限 ${range.min} 应通过`)
    must(normalizeValue(field, range.max, fallback).value === range.max, `${field} 取上限 ${range.max} 应通过`)
  }
})

check("布尔字段能吃下手写 YAML 的字符串写法", () => {
  for (const word of ["true", "1", "yes", "on", "TRUE"]) must(normalizeValue("coop.enabled", word, false).value === true, `${word} 应判为 true`)
  for (const word of ["false", "0", "no", "off", "FALSE"]) must(normalizeValue("coop.enabled", word, true).value === false, `${word} 应判为 false`)
  must(normalizeValue("coop.enabled", "随便写", true).bad, "不认识的值应判为坏值")
})

check("validate 会把坏值换回默认并保留好值", () => {
  const out = validate({ coop: { capacity: 99, maxTeams: 3, ttlMinutes: 240 } })
  must(out.coop.capacity === DEFAULTS.coop.capacity, "越界的 capacity 应退回默认")
  must(out.coop.maxTeams === 3, "合法的 maxTeams 应保留")
  must(out.coop.ttlMinutes === 240, "合法的 ttlMinutes 应保留")
  must(out.coop.remindBeforeMinutes === DEFAULTS.coop.remindBeforeMinutes, "缺失的键应补默认值")
})

check("merge 不吞 undefined / null（那是「没写」，不是「写成空」）", () => {
  const out = merge({ a: 1, b: { c: 2, d: 3 } }, { b: { c: undefined, d: null } })
  must(out.a === 1 && out.b.c === 2 && out.b.d === 3, `merge 结果不对：${JSON.stringify(out)}`)
})

check("writeField / readField 走点分路径", () => {
  const obj = {}
  writeField(obj, "coop.capacity", 4)
  must(readField(obj, "coop.capacity") === 4, "点分写入后应能读回")
  must(readField(obj, "coop.nope") === undefined, "不存在的键应返回 undefined")
  must(readField(undefined, "coop.capacity") === undefined, "源为 undefined 时不应抛错")
})

check("loadConfig 读的是环境变量指定的临时配置，不碰仓库里的 config.yaml", () => {
  const resolved = resolveConfigPath()
  must(path.resolve(resolved) === path.resolve(process.env.COMPASS_CONFIG), `resolveConfigPath() 应跟随 COMPASS_CONFIG，实际 ${resolved}`)
  must(!path.resolve(resolved).includes(path.join(pluginRoot, "config", "config.yaml")), "不应读到仓库里的 config/config.yaml")
  const cfg = loadConfig()
  must(cfg.coop.enabled === true, "临时配置应读到参考值")
})

check("reloadConfig 原地改写快照（引用不变，内容更新）", () => {
  const before = config
  const file = process.env.COMPASS_CONFIG
  const original = fs.readFileSync(file, "utf8")
  fs.writeFileSync(file, original.replace("capacity: 4", "capacity: 3"), "utf8")
  reloadConfig()
  must(config === before, "reloadConfig 应原地改写，引用不该变")
  must(config.coop.capacity === 3, `改完应读到 3，实际 ${config.coop.capacity}`)
  fs.writeFileSync(file, original, "utf8")
  reloadConfig()
  must(config.coop.capacity === 4, "改回后应读到 4")
})

check("读坏文件时 readCurrentConfigWithStatus 带回错误但仍然给出可用配置", () => {
  const file = process.env.COMPASS_CONFIG
  const backup = fs.readFileSync(file, "utf8")
  fs.writeFileSync(file, "coop: [这不是映射\n", "utf8")
  const read = readCurrentConfigWithStatus()
  must(read.error, "坏文件应带回 error")
  must(read.config.coop.capacity === DEFAULTS.coop.capacity, "坏文件时应退回默认值")
  fs.writeFileSync(file, backup, "utf8")
})

check("ensureConfig 不会覆盖已存在的配置", () => {
  const dir = path.dirname(process.env.COMPASS_CONFIG)
  const before = fs.readFileSync(process.env.COMPASS_CONFIG, "utf8")
  ensureConfig()
  must(fs.readFileSync(process.env.COMPASS_CONFIG, "utf8") === before, "已有配置不该被 example 覆盖")
  must(fs.existsSync(dir), "配置目录应存在")
})

check("moduleEnabled：群级显式值优先于全局配置", () => {
  const state = { schema: 1, groups: { 100000001: { coop: false } } }
  must(moduleEnabled(state, "100000001", "coop") === false, "群里关过的应返回 false")
  must(moduleEnabled(state, "100000001", "route") === true, "没切换过的应跟随全局 true")
  must(moduleEnabled(state, "999", "coop") === true, "没出现过的群应跟随全局 true")
  must(moduleEnabled({}, "999", "coop") === true, "没有 state 时应跟随全局 true")
})

await finish()
