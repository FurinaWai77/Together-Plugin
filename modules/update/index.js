/**
 * 更新转发：把 `#更新罗盘` 换成框架认识的插件名，再交给框架自己跑
 *
 * **本模块不实现更新**（设计文档 §6）：git、依赖安装、失败分类、自动重启
 * 全部由 `plugins/other/update.js` 负责，这里只做两件事：
 *
 * 1. 判断本插件目录能不能更新（不是 git 仓库时给人话，而不是静默）
 * 2. 造一个影子事件，把 `msg` 换成框架能认的插件名，调它的 `update()`
 *
 * 为什么不自己 `git pull`：框架那条链路里有「远程地址错误 / 合并冲突 / 分支偏离」
 * 的分类提示、`package.json` 变了才装依赖、更新完自动重启，重写一遍必然漏东西，
 * 而且会和框架的行为分叉。
 */
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { PLUGIN, PLUGIN_DIR, botRoot } from "../../components/constants.js"
import { ValidationError } from "../../components/base.js"
import { log } from "../../components/logger.js"

/** 框架的更新模块（相对 bot 根） */
const FRAMEWORK_UPDATE = ["plugins", "other", "update.js"]

/** 转发给框架的固定命令：插件名用目录名，框架的 `getPlugin()` 才认得出 */
export const FORWARD_MSG = `#更新${PLUGIN_DIR}`

/** 框架更新模块的绝对路径 */
export const frameworkUpdatePath = () => path.join(botRoot(), ...FRAMEWORK_UPDATE)

/** 本插件目录的默认位置 */
export const pluginDir = () => path.join(botRoot(), "plugins", PLUGIN_DIR)

/**
 * 本插件目录是不是 git 仓库
 *
 * 框架的 `getPlugin()` 也查 `.git`，但它查不到时是**静默 return false**；
 * 我们提前查一次，好把「目录不对」和「命令被吃掉了」区分开。
 */
export const isGitRepo = (dir = pluginDir()) => {
  try {
    return fs.statSync(path.join(dir, ".git")).isDirectory()
  } catch {
    return false
  }
}

/** 目录不能更新时抛人话；单独导出是为了套件能直接验文案（不触发真实更新） */
export const assertUpdatable = (dir = pluginDir()) => {
  if (isGitRepo(dir)) return true
  throw new ValidationError(
    `本插件目录不是 git 仓库，没法自动更新。\n` +
      `请把 ${PLUGIN} 以 git clone 的方式放进 <bot根>/plugins/ 后再试，或手动更新。`,
  )
}

/** 加载框架的更新模块；加载不了抛 ValidationError（这是环境问题，不是用户敲错了） */
const loadFrameworkUpdate = async () => {
  const file = frameworkUpdatePath()
  if (!fs.existsSync(file)) {
    throw new ValidationError(`找不到框架的更新模块（${file}）。本命令要配合 TRSS-Yunzai 使用，标准框架自带它。`)
  }
  const mod = await import(pathToFileURL(file).href).catch(err => {
    throw new ValidationError(`加载框架更新模块失败：${err?.message ?? err}`)
  })
  const Update = mod.update
  if (typeof Update !== "function") {
    throw new ValidationError("框架的更新模块里没有导出 update 类，可能被改过。请手动更新本插件。")
  }
  return Update
}

/**
 * 转发一次更新
 *
 * @param e 原始事件（只读：`Object.create` 出来的影子事件覆盖字段不会影响它）
 * @param options.dir 覆盖插件目录（套件用；默认 `<bot根>/plugins/<插件>`）
 * @returns 框架 `update()` 的返回值；它 return false 表示「没接住」，我们要接着把命令让出去
 */
export async function forwardUpdate(e, { dir = pluginDir() } = {}) {
  assertUpdatable(dir)

  const Update = await loadFrameworkUpdate()

  /**
   * 影子事件：原样继承 `e` 的所有字段，只覆盖 `msg`
   *
   * 不能直接改 `e.msg`：改了之后同一条消息后面的插件看到的也是新消息，等于篡改事件。
   * 用 `Object.create(e)` 做原型继承，框架里 `this.e.xxx` 的读取行为与真实事件一致。
   */
  const shadow = Object.create(e)
  shadow.msg = FORWARD_MSG

  const instance = new Update()
  instance.e = shadow
  log("info", `[Together] 转发更新：${e?.msg} → ${FORWARD_MSG}`)
  return instance.update()
}
