/** 插件入口：生成配置 → 启动目录 → 加载 apps/ 下的入口类 */
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { ensureConfig } from "./components/config.js"
import { ensureDataDir } from "./components/state.js"
import { PLUGIN, pluginRoot } from "./components/constants.js"
import { log } from "./components/logger.js"

const appsDir = path.join(pluginRoot, "apps")

/** 插件类在框架里靠 `prototype` 是只读属性来认（与 abyss-queue 同一判据） */
const isPluginClass = value =>
  typeof value === "function" && Object.getOwnPropertyDescriptor(value, "prototype")?.writable === false

ensureConfig()
ensureDataDir()

const apps = {}
const files = await fs.promises
  .readdir(appsDir)
  .then(list => list.filter(file => file.endsWith(".js")).sort())
  .catch(err => {
    log("error", `[Compass] 读不到 apps/ 目录（${appsDir}）：${String(err?.message ?? err)}`)
    return []
  })

const loaded = await Promise.allSettled(files.map(file => import(pathToFileURL(path.join(appsDir, file)).href)))

for (const [i, result] of loaded.entries()) {
  const file = files[i]
  if (result.status === "rejected") {
    log("error", `[Compass] 加载 ${file} 失败：${String(result.reason?.stack ?? result.reason)}`)
    continue
  }
  const AppClass = Object.values(result.value).find(isPluginClass)
  if (!AppClass) {
    log("warn", `[Compass] ${file} 里没有导出插件类，已跳过`)
    continue
  }
  apps[AppClass.name] = AppClass
}

export { apps, PLUGIN }
