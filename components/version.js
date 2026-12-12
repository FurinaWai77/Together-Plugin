/** 版本与版权行（插件版本取 package.json，框架名与版本取 bot 根） */
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { PLUGIN, botRoot } from "./constants.js"

const require = createRequire(import.meta.url)
const pkg = require("../package.json")

export const pluginVersion = pkg.version ?? "0.0.0"
export const pluginName = PLUGIN

const UNKNOWN = { name: "Yunzai-Bot", version: "未知" }

/**
 * 框架信息：从 `botRoot()` 读 `<bot>/package.json`
 *
 * 用 `botRoot()` 而不是自己按位置推：独立 checkout 时它靠 `TOGETHER_BOT_ROOT` /
 * `test/.bot-root` 也能定位到真 bot，页脚才显示得出框架版本而不是「未知」。
 */
function readHost() {
  try {
    const hostPkg = JSON.parse(fs.readFileSync(path.join(botRoot(), "package.json"), "utf8"))
    const raw = String(hostPkg?.name ?? "")
    /** trss-yunzai 的包名不是给人看的，显示名照社区习惯写 */
    const name = /trss/i.test(raw) ? "TRSS-Yunzai" : raw || UNKNOWN.name
    return { name, version: String(hostPkg?.version ?? UNKNOWN.version) }
  } catch {
    return UNKNOWN
  }
}

export const host = readHost()
export const yunzaiName = host.name
export const yunzaiVersion = host.version

/** 页脚：`Created By TRSS-Yunzai 3.1.3 & 罗盘 0.1.0` */
export const versionFooter = (name = pluginName) =>
  `Created By ${yunzaiName} ${yunzaiVersion} & ${name} ${pluginVersion}`
