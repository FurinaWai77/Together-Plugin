/**
 * 更新别名：`#更新罗盘` 只做转发，不实现更新
 *
 * 这一套的重点不是「能更新」，而是**别把别人的命令吃掉**：
 * Atlas-Plugin 有一条 `^#(.+)$` 兜底规则，框架 `plugins/other/update.js` 的
 * `^#(安?静)?(强制)?更新` 也会命中 `#更新…` 这类消息但认不出插件名、静默放行。
 *
 * 0.6.1 起命令名从 `#更新联机` 改成 `#联机更新`；0.11.0 起改成 `#更新罗盘`
 * 用 `^#(安?静)?(强制)?更新` 做 accept 前缀拦截，命中就 `return 'return'`，
 * 以「更新」开头的命令在装了它的机器上会被整条吞掉。这里也钉住这一点。
 *
 * 真机的 git / 依赖 / 重启不在这里跑（套件里没有 git 仓库，也不该跑）。
 */
import "./env.mjs"
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { createChecker, installFrameworkStubs, must, pluginRoot, tmpDir } from "./_helper.mjs"

/** 桩必须在 import 插件代码之前装好（`components/base.js` 求值时要抓 globalThis.plugin） */
installFrameworkStubs()

const { check, finish } = createChecker("更新别名")

/** 插件代码一律动态 import：静态 import 会先于 installFrameworkStubs() 求值 */
const load = rel => import(pathToFileURL(path.join(pluginRoot, rel)).href)

const update = await load("modules/update/index.js")
const constants = await load("components/constants.js")
const { COMMANDS, PLUGIN, PLUGIN_DIR, UPDATE_PRIORITY } = constants

const cmd = COMMANDS.find(c => c.key === "updateSelf")

check("命令清单里有 #更新罗盘，且标为 ready、master、挂在 update app 上", () => {
  must(cmd, "COMMANDS 里没有 updateSelf")
  must(cmd.ready === true, "updateSelf 应标记为 ready")
  must(cmd.who === "master", `updateSelf 的 who 应是 master，实际 ${cmd.who}`)
  must(cmd.app === "update", `updateSelf 应挂在 update app 上，实际 ${cmd.app}`)
})

check("只认整串 #更新罗盘，旧名与尾巴一律不接", () => {
  must(cmd.reg.test("#更新罗盘"), "应匹配「#更新罗盘」")
  /** 尾随内容不接：接了我们也不知道框架该怎么处理，反而挡掉了框架自己的 #强制更新 */
  for (const msg of ["#更新罗盘 强制", "#更新罗盘多余", "#联机", "#更新联机", "#联机更新", "#更新Compass-Plugin"]) {
    must(!cmd.reg.test(msg), `不该匹配「${msg}」`)
  }
})

check("命令名不以「更新」开头（#更新罗盘 是用户 2026-12-13 定的显式例外）", () => {
  /**
   * MCSM-Plugin `apps/restart.js` 的 `accept()`：
   *   if (/^#(安?静)?(强制)?更新/.test(e.msg)) { ... return 'return' }
   * 框架 `loader.js` 拿到 `'return'` 就直接结束派发，后面的插件一个都看不到。
   * 所以本插件的命令名必须避开这个前缀。
   */
  const mcsmPrefix = /^#(安?静)?(强制)?更新/
  /**
   * 显式例外（用户 2026-12-13 定）：本条命令就叫 `#更新罗盘`。
   * 装了 MCSM-Plugin 的机器上它会先被 accept 接走；那时要改回 `#罗盘更新`。
   */
  const EXEMPT = new Set(["updateSelf"])
  for (const other of COMMANDS) {
    if (EXEMPT.has(other.key)) continue
    must(!mcsmPrefix.test(other.cmd), `命令「${other.cmd}」以「#更新」开头，会被 MCSM-Plugin 吞掉`)
  }
  must(EXEMPT.has(cmd.key), "例外只允许 updateSelf")
})

check("转发给框架的命令串是插件目录名（框架的 getPlugin 才认得出）", () => {
  must(update.FORWARD_MSG === `#更新${PLUGIN_DIR}`, `转发命令应为 #更新${PLUGIN_DIR}（目录名），实际 ${update.FORWARD_MSG}`)
  /** 框架的 getPlugin 只认 <名> / <名>-Plugin / <名>-plugin，我们的目录名要能直接对上 */
  must(update.FORWARD_MSG.endsWith(PLUGIN_DIR), "转发命令里的插件名应与目录名一致")
})

check("优先级排在 Atlas 兜底与模块命令之前", () => {
  must(UPDATE_PRIORITY === -201000, `UPDATE_PRIORITY 应为 -201000，实际 ${UPDATE_PRIORITY}`)
  must(UPDATE_PRIORITY < constants.PRIORITY, "更新别名应比模块命令更靠前")
  must(UPDATE_PRIORITY < 10000, "更新别名应排在 Atlas 的 ^#(.+)$ 兜底（10000）之前")
  /** 0.7.0：模块命令已压到 -200000，更新再靠前 1000，仍要早于 Meta 的 -100000 */
  must(UPDATE_PRIORITY < -100000, `更新别名应排在 Meta 的 PREEMPT_PRIORITY（-100000）之前，实际 ${UPDATE_PRIORITY}`)
})

check("插件目录路径与框架更新模块路径都从 bot 根算起", () => {
  must(update.pluginDir().endsWith(path.join("plugins", PLUGIN_DIR)), `pluginDir 应以 plugins/${PLUGIN_DIR} 结尾，实际 ${update.pluginDir()}`)
  must(update.frameworkUpdatePath().endsWith(path.join("plugins", "other", "update.js")), `frameworkUpdatePath 不对：${update.frameworkUpdatePath()}`)
})

check("目录不是 git 仓库时 assertUpdatable 抛人话（不是静默）", () => {
  const dir = tmpDir("no-git")
  must(!update.isGitRepo(dir), "刚建的空目录不该被认成 git 仓库")
  let err = null
  try {
    update.assertUpdatable(dir)
  } catch (e) {
    err = e
  }
  must(err, "不是 git 仓库时应抛错")
  must(err.name === "ValidationError", `应抛 ValidationError（业务提示，不打堆栈），实际 ${err.name}`)
  must(/不是 git 仓库/.test(err.message), `提示里应说明原因，实际：${err.message}`)
  must(/git clone/.test(err.message), `提示里应给出解法，实际：${err.message}`)
})

check("目录是 git 仓库时 assertUpdatable 放行", () => {
  const dir = tmpDir("with-git")
  fs.mkdirSync(path.join(dir, ".git"), { recursive: true })
  must(update.isGitRepo(dir), "有 .git 目录时应认成 git 仓库")
  must(update.assertUpdatable(dir) === true, "assertUpdatable 应返回 true")
})

/**
 * 转发链路的端到端验证
 *
 * 造一个假 bot 根：`plugins/<实际目录名>/.git`（骗过仓库检查）+ `plugins/other/update.js`
 * （照框架的类形状写一个会记录 `this.e.msg` 的替身），然后跑真正的 `forwardUpdate`。
 * 验的是「影子事件有没有把消息换对、有没有污染原事件、有没有把返回值透传」。
 */
globalThis.__PLUGIN_DIR = PLUGIN_DIR

const fakeRoot = tmpDir("fake-bot")
fs.mkdirSync(path.join(fakeRoot, "plugins", "Together-Plugin", ".git"), { recursive: true })
fs.mkdirSync(path.join(fakeRoot, "plugins", "other"), { recursive: true })
fs.writeFileSync(
  path.join(fakeRoot, "plugins", "other", "update.js"),
  `export class update extends globalThis.plugin {
  constructor() {
    super({ name: "更新", rule: [] })
  }
  async update() {
    globalThis.__forwarded = { msg: this.e.msg, isMaster: this.e.isMaster, groupId: this.e.group_id }
    return this.e.msg === "#更新" + globalThis.__PLUGIN_DIR ? true : false
  }
}
`,
  "utf8",
)

await check("forwardUpdate 把消息换成框架认得的插件名，且不动原事件", async () => {
  const prev = process.env.TOGETHER_BOT_ROOT
  process.env.TOGETHER_BOT_ROOT = fakeRoot
  try {
    globalThis.__forwarded = null
    const e = { isGroup: true, isMaster: true, group_id: "100000001", user_id: "200000002", msg: "#更新罗盘" }
    const out = await update.forwardUpdate(e)
    must(out === true, `框架的 update() 应被调用并返回 true，实际 ${out}`)
    must(globalThis.__forwarded, "框架的 update() 没有被调用")
    must(globalThis.__forwarded.msg === update.FORWARD_MSG, `影子事件的 msg 应为 ${update.FORWARD_MSG}，实际 ${globalThis.__forwarded.msg}`)
    must(globalThis.__forwarded.groupId === "100000001", "影子事件应继承原事件的字段")
    must(e.msg === "#更新罗盘", `原事件的 msg 不该被改，实际 ${e.msg}`)
  } finally {
    if (prev === undefined) delete process.env.TOGETHER_BOT_ROOT
    else process.env.TOGETHER_BOT_ROOT = prev
  }
})

await check("forwardUpdate 在目录不是 git 仓库时抛 ValidationError，不加载框架模块", async () => {
  const prev = process.env.TOGETHER_BOT_ROOT
  process.env.TOGETHER_BOT_ROOT = fakeRoot
  try {
    const e = { isGroup: true, isMaster: true, msg: "#更新罗盘" }
    let err = null
    try {
      await update.forwardUpdate(e, { dir: tmpDir("still-no-git") })
    } catch (error) {
      err = error
    }
    must(err?.name === "ValidationError", `应抛 ValidationError，实际 ${err?.name ?? "没抛错"}`)
  } finally {
    if (prev === undefined) delete process.env.TOGETHER_BOT_ROOT
    else process.env.TOGETHER_BOT_ROOT = prev
  }
})

await finish()
