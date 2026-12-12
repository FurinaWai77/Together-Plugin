/**
 * 锅巴面板：schema 与配置字段必须一一对应，保存链路不许写坏文件
 *
 * 面板是「配置写坏」最容易发生的地方（用户手填、旧版本残留、并发保存），
 * 所以这里既验字段对齐，也验**保存失败时一个字节都不写**。
 */
import "./env.mjs"
import fs from "node:fs"
import { pathToFileURL } from "node:url"
import {
  CONFIG_FIELDS,
  DEFAULTS,
  FIELD_RANGES,
  readCurrentConfigWithStatus,
  readField,
} from "../components/config.js"
import { createChecker, must, pluginRoot, same } from "./_helper.mjs"

const { check, finish } = createChecker("锅巴面板")

const { supportGuoba } = await import(pathToFileURL(`${pluginRoot}/guoba.support.js`).href)
const support = supportGuoba()
const schemas = support.configInfo.schemas

/** 面板上的字段（分组头与警告条没有 field） */
const panelFields = schemas.filter(s => s.field && !s.field.startsWith("_")).map(s => s.field)

check("supportGuoba 返回锅巴要的三件套", () => {
  must(support.pluginInfo?.name === "Together-Plugin", `pluginInfo.name 应为 Together-Plugin，实际 ${support.pluginInfo?.name}`)
  must(typeof support.pluginInfo?.title === "string" && support.pluginInfo.title, "pluginInfo.title 不能为空")
  must(typeof support.pluginInfo?.description === "string" && support.pluginInfo.description, "pluginInfo.description 不能为空")
  must(Array.isArray(support.pluginInfo?.author), "pluginInfo.author 应为数组")
  must(support.pluginInfo?.isV3 === true, "pluginInfo.isV3 应为 true")
  must(typeof support.configInfo?.getConfigData === "function", "缺 getConfigData")
  must(typeof support.configInfo?.setConfigData === "function", "缺 setConfigData")
})

check("schema 字段与 CONFIG_FIELDS 完全一致（漏一个就有一项配不了）", () => {
  const missing = CONFIG_FIELDS.filter(f => !panelFields.includes(f))
  const extra = panelFields.filter(f => !CONFIG_FIELDS.includes(f))
  must(missing.length === 0, `面板缺字段：${missing.join("、")}`)
  must(extra.length === 0, `面板多出代码里没有的字段：${extra.join("、")}`)
  must(new Set(panelFields).size === panelFields.length, "面板里有重复字段")
})

check("每个字段都有 label 与 component", () => {
  for (const s of schemas.filter(s => s.field && !s.field.startsWith("_"))) {
    must(typeof s.label === "string" && s.label.trim(), `${s.field} 缺 label`)
    must(typeof s.component === "string" && s.component.trim(), `${s.field} 缺 component`)
  }
})

check("三个模块各有一个 SOFT_GROUP_BEGIN 分组头", () => {
  const heads = schemas.filter(s => s.component === "SOFT_GROUP_BEGIN").map(s => s.label)
  must(heads.length === 3, `应有 3 个分组头，实际 ${heads.length}：${heads.join("、")}`)
  must(
    same(heads, ["联机", "路线查询", "抽卡"]),
    `分组头应为 联机 / 路线查询 / 抽卡，实际 ${heads.join("、")}`,
  )
})

check("分组头是整份 schema 的第一项（否则锅巴会把分组挤到警告下面）", () => {
  must(schemas[0].component === "SOFT_GROUP_BEGIN", `第一项应是分组头，实际 ${JSON.stringify(schemas[0])}`)
})

check("数值字段的 min / max 与 FIELD_RANGES 一致（两边漂移会让人存不进合法值）", () => {
  for (const [field, range] of Object.entries(FIELD_RANGES)) {
    const s = schemas.find(x => x.field === field)
    must(s, `面板里找不到 ${field}`)
    must(s.component === "InputNumber", `${field} 应使用 InputNumber，实际 ${s.component}`)
    const props = s.componentProps ?? {}
    must(props.min === range.min, `${field} 的 min 应为 ${range.min}，实际 ${props.min}`)
    must(props.max === range.max, `${field} 的 max 应为 ${range.max}，实际 ${props.max}`)
  }
})

check("布尔字段用 Switch，且默认值也是布尔", () => {
  for (const field of CONFIG_FIELDS) {
    const fallback = readField(DEFAULTS, field)
    if (typeof fallback !== "boolean") continue
    const s = schemas.find(x => x.field === field)
    must(s?.component === "Switch", `${field} 默认值是布尔，面板应使用 Switch，实际 ${s?.component}`)
  }
})

check("每个字段都写了 bottomHelpMessage（面板上只有标签会让人猜）", () => {
  const missing = schemas.filter(s => s.field && !s.field.startsWith("_") && !String(s.bottomHelpMessage ?? "").trim()).map(s => s.field)
  must(missing.length === 0, `这些字段没有说明：${missing.join("、")}`)
})

check("getConfigData 返回点分扁平对象，值与当前配置一致", () => {
  const data = support.configInfo.getConfigData()
  for (const field of CONFIG_FIELDS) must(field in data, `getConfigData 缺 ${field}`)
  const diff = CONFIG_FIELDS.filter(f => !same(data[f], readField(DEFAULTS, f)))
  must(diff.length === 0, `面板值与默认值不一致：${diff.map(f => `${f}=${JSON.stringify(data[f])}`).join("、")}`)
  must(typeof data._runtime_info === "string" && data._runtime_info.includes("插件版本"), "_runtime_info 应带插件版本")
  must(!data._panel_warning, "配置正常时不该出现警告条")
})

/** 造一个锅巴的 Result 替身：只记结果，不抛 */
const makeResult = () => {
  const calls = []
  return {
    calls,
    ok: (payload, msg) => {
      calls.push({ type: "ok", payload, msg })
      return { type: "ok", msg }
    },
    error: msg => {
      calls.push({ type: "error", msg })
      return { type: "error", msg }
    },
  }
}

await check("setConfigData 能把改过的值写进配置文件并立即生效", async () => {
  const Result = makeResult()
  const before = fs.readFileSync(process.env.TOGETHER_CONFIG, "utf8")
  const res = await support.configInfo.setConfigData(
    { "coop.capacity": 2, "coop.maxTeams": 8 },
    { Result },
  )
  must(res.type === "ok", `保存应成功，实际 ${res.type}：${res.msg}`)
  const parsed = readCurrentConfigWithStatus().config
  must(parsed.coop.capacity === 2, `coop.capacity 应为 2，实际 ${parsed.coop.capacity}`)
  must(parsed.coop.maxTeams === 8, `coop.maxTeams 应为 8，实际 ${parsed.coop.maxTeams}`)
  /** 没提交的键不能被抹成默认值 */
  must(parsed.coop.ttlMinutes === DEFAULTS.coop.ttlMinutes, "没提交的字段应保持原值")
  fs.writeFileSync(process.env.TOGETHER_CONFIG, before, "utf8")
  const { reloadConfig } = await import("../components/config.js")
  reloadConfig()
})

await check("setConfigData 遇到写不成 YAML 的值时拒绝保存，且文件一个字节都不动", async () => {
  const Result = makeResult()
  const before = fs.readFileSync(process.env.TOGETHER_CONFIG, "utf8")
  /** 数值字段给个对象：渲染出来必然是错的 YAML 结构 */
  const res = await support.configInfo.setConfigData({ "coop.capacity": { 坏: "值" } }, { Result })
  must(res.type === "error", `应拒绝保存，实际 ${res.type}`)
  must(/没有被改动/.test(res.msg), `错误文案应点明文件没被改动，实际：${res.msg}`)
  must(fs.readFileSync(process.env.TOGETHER_CONFIG, "utf8") === before, "拒绝保存时文件不该被改动")
})

await check("setConfigData 在配置读不出来时仍能救回，并在回执里点明", async () => {
  const Result = makeResult()
  const before = fs.readFileSync(process.env.TOGETHER_CONFIG, "utf8")
  fs.writeFileSync(process.env.TOGETHER_CONFIG, "coop: [坏掉的\n", "utf8")
  const res = await support.configInfo.setConfigData({ "coop.capacity": 3 }, { Result })
  must(res.type === "ok", `应能救回并保存，实际 ${res.type}：${res.msg}`)
  must(/读不出来|参考默认值/.test(res.msg), `回执应点明原配置坏了，实际：${res.msg}`)
  const parsed = readCurrentConfigWithStatus().config
  must(parsed.coop.capacity === 3, `救回后应写入 3，实际 ${parsed.coop.capacity}`)
  fs.writeFileSync(process.env.TOGETHER_CONFIG, before, "utf8")
  const { reloadConfig } = await import("../components/config.js")
  reloadConfig()
})

await finish()

