/** 锅巴接入：schema 按模块拆文件，这里只拼装与读写 */
import fs from "node:fs"
import path from "node:path"
import YAML from "yaml"
import {
  CONFIG_FIELDS,
  DEFAULTS,
  defSetPath,
  normalizeValue,
  readCurrentConfigWithStatus,
  readField,
  reloadConfig,
  renderDefSet,
  resolveConfigPath,
} from "../components/config.js"
import { PLUGIN, PLUGIN_DSC, PLUGIN_TITLE } from "../components/constants.js"
import { log } from "../components/logger.js"
import { pluginVersion, yunzaiName, yunzaiVersion } from "../components/version.js"
import { getSchema as coopSchema } from "./coop.js"
import { getSchema as routeSchema } from "./route.js"
import { getSchema as gachaSchema } from "./gacha.js"

export const WARN_FIELD = "_panel_warning"

const pluginInfo = {
  name: PLUGIN,
  title: PLUGIN_TITLE,
  description: PLUGIN_DSC,
  author: ["Together-Plugin"],
  authorLink: [],
  link: "",
  isV3: true,
  isV2: false,
}

/**
 * 配置读不出来时，在面板顶上挂一条只读提示
 *
 * 放在第一个字段之后（而不是最前）：锅巴的分组头必须是第一项，
 * 否则「联机 / 生日 / 周报」三个分组会全挤在警告下面。
 */
const warnSchema = () => ({
  field: WARN_FIELD,
  label: "配置警告",
  component: "InputTextArea",
  componentProps: { disabled: true, rows: 3 },
  show: ({ model }) => Boolean(model?.[WARN_FIELD]),
})

const withWarnBanner = list => (list.length ? [list[0], warnSchema(), ...list.slice(1)] : [warnSchema()])

/** 面板上要显示的字段（= 全部配置字段，本插件没有隐藏项） */
const PANEL_FIELDS = CONFIG_FIELDS

const runtimeInfo = () => {
  const startedAt = new Date(Date.now() - Math.round(process.uptime() * 1000))
  const started = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(startedAt)
  return [
    `插件版本：${pluginVersion}`,
    `框架版本：${yunzaiName} ${yunzaiVersion}`,
    `进程启动：${started}`,
    "配置热重载：是（锅巴保存后立即 reloadConfig）",
    "代码热重载：否（JS 模块不会自动替换，更新代码需重启机器人）",
  ].join("\n")
}

export function supportGuoba() {
  return {
    pluginInfo,
    configInfo: {
      schemas: withWarnBanner([...coopSchema(), ...routeSchema(), ...gachaSchema()]),

      getConfigData() {
        const read = readCurrentConfigWithStatus()
        const data = { _runtime_info: runtimeInfo() }
        for (const field of PANEL_FIELDS) data[field] = readField(read.config, field)
        if (read.error) data[WARN_FIELD] = `⚠ ${read.error}\n当前面板显示的是「参考默认值」，不是你原来的配置。`
        return data
      },

      /**
       * 保存：渲染模板 → 解析回来 → 逐键比对 → 全对才落盘
       *
       * 中间任何一步不对都 `Result.error` 并且**一个字节都不写**（§12.4 第 2、3 条）。
       */
      async setConfigData(data, { Result }) {
        try {
          const target = resolveConfigPath()
          let template
          try {
            template = fs.readFileSync(defSetPath, "utf8")
          } catch (err) {
            return Result.error(`读不到配置模板 ${defSetPath}：${err?.message ?? err}`)
          }

          const values = {}
          for (const field of PANEL_FIELDS) if (field in data) values[field] = data[field]

          /**
           * 先按字段规则过一遍
           *
           * 只比「渲染再解析回来是否一致」是不够的：`{坏: "值"}` 这种对象能原样往返，
           * 落盘之后 `validate()` 才把它换回默认值 —— 面板显示保存成功、文件里却是垃圾。
           * 所以这里要求每个提交的值本身就在合法域内。
           */
          const invalid = []
          for (const [field, want] of Object.entries(values)) {
            const { bad } = normalizeValue(field, want, readField(DEFAULTS, field))
            if (bad) invalid.push(field)
          }
          if (invalid.length)
            return Result.error(
              `保存被拒绝（你的文件没有被改动）：这些值不在允许范围内 —— ${invalid.join("、")}。` +
                `数字项请填范围内的整数，开关项只能是开或关`,
            )

          const read = readCurrentConfigWithStatus()
          const text = renderDefSet(values, template)

          let parsed
          try {
            parsed = YAML.parse(text)
          } catch (err) {
            return Result.error(
              `渲染出的配置解析不回来，已放弃保存（你的文件没有被改动）：${String(err?.message ?? err).split("\n")[0]}`,
            )
          }

          const diff = Object.entries(values).filter(
            ([field, want]) => JSON.stringify(readField(parsed, field)) !== JSON.stringify(want),
          )
          if (diff.length)
            return Result.error(
              `保存被拒绝（你的文件没有被改动）：这些值写不成有效的 YAML —— ${diff.map(([f]) => f).join("、")}。` +
                `多半是值里混了引号 / 反斜杠 / 制表符这类字符，清掉再保存`,
            )

          fs.mkdirSync(path.dirname(target), { recursive: true })
          fs.writeFileSync(target, text, "utf8")
          reloadConfig()

          const notes = []
          if (read.error) notes.push(`原配置读不出来（${read.error}），其余键已按参考默认值重写，请核对一遍`)
          notes.push("已生效")
          return Result.ok({}, `保存成功~ ${notes.join("；")}`)
        } catch (err) {
          log("error", `[Together] 锅巴保存配置失败：${String(err?.stack ?? err)}`)
          return Result.error(`保存失败：${err?.message ?? err}`)
        }
      },
    },
  }
}

/** 默认值导出给测试比对（schema 的默认值必须与 DEFAULTS 一致） */
export const panelDefaults = () => DEFAULTS
