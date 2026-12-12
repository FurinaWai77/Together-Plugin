/**
 * 导入冒烟：入口能被框架加载，五个 app 的 rule 表与命令清单一致
 *
 * 这里**不启动框架**，只把 `index.js` 按框架的方式跑一遍：
 * 读 `export { apps }`，逐个 `new`，再核对 rule 的正则与 fnc。
 * 抓的是「路径写错 / 类没导出 / 正则漏写」这类一上线就全挂的问题。
 */
import "./env.mjs"
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { COMMANDS, MODULES, PLUGIN, PRIORITY, REG, UPDATE_PRIORITY } from "../components/constants.js"
import { createChecker, installFrameworkStubs, must, pluginRoot, same } from "./_helper.mjs"

/** 桩必须在 import 插件代码之前装好（base.js 求值时就要抓 globalThis.plugin） */
const sent = installFrameworkStubs()

const { check, finish } = createChecker("导入冒烟")

const mod = await import(pathToFileURL(path.join(pluginRoot, "index.js")).href)
const apps = mod.apps ?? {}

check("index.js 导出 apps，且五个入口都在", () => {
  const names = Object.keys(apps).sort()
  must(names.length > 0, "apps 是空的")
  const expected = [
    "TogetherAdmin",
    "TogetherCoop",
    "TogetherHelp",
    "TogetherRoute",
    "TogetherUpdate",
  ]
  const missing = expected.filter(n => !names.includes(n))
  must(missing.length === 0, `apps 里缺：${missing.join("、")}（实际：${names.join("、")}）`)
})

check("每个 app 都是能被 new 出来的插件类（prototype 只读）", () => {
  for (const [name, AppClass] of Object.entries(apps)) {
    must(typeof AppClass === "function", `${name} 不是函数`)
    must(Object.getOwnPropertyDescriptor(AppClass, "prototype")?.writable === false, `${name}.prototype 不是只读属性，框架会跳过它`)
    const inst = new AppClass()
    must(inst.name === PLUGIN, `${name}.name 应为 ${PLUGIN}，实际 ${inst.name}`)
    /** 更新别名单独用 UPDATE_PRIORITY，其余 app 统一 PRIORITY（见 constants.js 的注释） */
    const want = name === "TogetherUpdate" ? UPDATE_PRIORITY : PRIORITY
    must(inst.priority === want, `${name}.priority 应为 ${want}，实际 ${inst.priority}`)
    must(inst.event === "message", `${name}.event 应为 message，实际 ${inst.event}`)
    must(Array.isArray(inst.rule) && inst.rule.length > 0, `${name}.rule 不能为空`)
  }
})

check("每条 rule 的 reg 是正则、fnc 是类上真实存在的方法", () => {
  for (const [name, AppClass] of Object.entries(apps)) {
    const inst = new AppClass()
    for (const rule of inst.rule) {
      must(rule.reg instanceof RegExp, `${name} 的某条 rule 的 reg 不是正则：${rule.reg}`)
      must(typeof rule.fnc === "string" && rule.fnc, `${name} 的某条 rule 缺 fnc`)
      must(typeof inst[rule.fnc] === "function", `${name} 上没有方法 ${rule.fnc}`)
    }
  }
})

check("五个 app 的 rule 合起来正好覆盖命令清单里的全部命令（不漏不重）", () => {
  const seen = []
  for (const AppClass of Object.values(apps)) {
    for (const rule of new AppClass().rule) {
      const hit = COMMANDS.filter(c => String(c.reg) === String(rule.reg))
      must(hit.length === 1, `rule ${rule.reg} 在命令清单里对不上唯一一条命令（命中 ${hit.length} 条）`)
      seen.push(hit[0].key)
    }
  }
  const missing = COMMANDS.filter(c => !seen.includes(c.key)).map(c => c.key)
  const dup = seen.filter((k, i) => seen.indexOf(k) !== i)
  must(missing.length === 0, `这些命令没有挂到任何 app：${missing.join("、")}`)
  must(dup.length === 0, `这些命令被挂了不止一次：${dup.join("、")}`)
})

check("命令清单里的 app 归属与真实挂载位置一致", () => {
  const where = {}
  for (const [name, AppClass] of Object.entries(apps)) for (const rule of new AppClass().rule) where[String(rule.reg)] = name
  const wrong = []
  const expected = {
    coop: "TogetherCoop",
    route: "TogetherRoute",
    gacha: "TogetherGacha",
    help: "TogetherHelp",
    admin: "TogetherAdmin",
    update: "TogetherUpdate",
  }
  for (const c of COMMANDS) {
    const actual = where[String(c.reg)]
    if (actual !== expected[c.app]) wrong.push(`${c.key} 挂在 ${actual}，清单说是 ${c.app}→${expected[c.app]}`)
  }
  must(wrong.length === 0, wrong.join("；"))
})

check("联机 app 里 #组队结束 / #组队解散 排在 #组队 之前（否则会被 #组队 吃掉）", () => {
  const inst = new apps.TogetherCoop()
  const regs = inst.rule.map(r => String(r.reg))
  const idxFinish = regs.indexOf(String(REG.coopFinish))
  const idxDissolve = regs.indexOf(String(REG.coopDissolve))
  const idxBoard = regs.indexOf(String(REG.coopBoard))
  must(idxFinish >= 0 && idxDissolve >= 0 && idxBoard >= 0, "联机 app 少了某条规则")
  must(idxFinish < idxBoard, `#组队结束 必须排在 #组队 之前（现在 ${idxFinish} vs ${idxBoard}）`)
  must(idxDissolve < idxBoard, `#组队解散 必须排在 #组队 之前（现在 ${idxDissolve} vs ${idxBoard}）`)
})

check("每条 ready 命令的正则都能匹配自己的示例串", () => {
  const samples = {
    coopFinish: "#组队结束 2",
    coopDissolve: "#组队解散",
    coopBoard: "#组队 周本",
    coopJoin: "#上车",
    coopLeave: "#下车 1",
    routeQuery: "#路线 丘丘人",
    routeMenu: "#锄地指令",
    routeLimits: "#上限与刷新",
    routeMining: "#锄地挖矿指令",
    gachaSave: "#攒抽",
    gachaHelp: "#抽卡帮助",
    gachaTen: "#十连角色2",
    gachaProbability: "#抽卡概率 180 2命",
    gachaSaveSettings: "#攒抽设置 跨度 2",
    gachaPink: "#粉球 20 原石 15000 星辉 20",
    gachaPinkClear: "#清空粉球 原石",
    gachaPinkQuery: "#我的粉球",
    gachaSwitch: "#抽卡开关",
    routeGather: "#单人采集指令",
    routeStarter: "#萌新锄地指南",
    routeTips: "#锄地技巧收录整合",
    helpSelf: "#罗盘帮助",
    coopHelp: "#联机帮助",
    coopSwitch: "#联机开关",
    routeSwitch: "#路线开关",

    updateSelf: "#更新罗盘",
  }
  const failed = []
  for (const c of COMMANDS) {
    const sample = samples[c.key]
    must(sample, `命令清单里的 ${c.key} 没有对应的示例串，测试要跟着补`)
    if (!c.reg.test(sample)) failed.push(`${c.key} 匹配不上「${sample}」`)
  }
  must(failed.length === 0, failed.join("；"))
})

check("#组队 不会误吃 #组队结束 / #组队解散 / #联机开关", () => {
  for (const msg of ["#组队结束", "#组队解散 1", "#联机开关"]) {
    must(!REG.coopBoard.test(msg), `#组队 的正则不该匹配「${msg}」`)
  }
  must(REG.coopBoard.test("#组队"), "#组队 应匹配不带参数的形式")
  must(REG.coopBoard.test("#组队 周本 今晚8点"), "#组队 应匹配带目标的形式")
})


check("#路线 与 #路线开关 各走各的（前者必须整串匹配）", () => {
  must(REG.routeQuery.test("#路线"), "#路线 应匹配不带参数的形式")
  must(REG.routeQuery.test("#路线 丘丘人"), "#路线 应匹配带词条的形式")
  must(REG.routeSwitch.test("#路线开关"), "#路线开关 应匹配")
  /** 两个 app 同为 4000，`#路线` 只要多匹配一点就会把开关命令吃掉 */
  must(!REG.routeQuery.test("#路线开关"), "#路线 不该匹配 #路线开关")
})

check("路线模块的命令互不吃（`#路线` 不会接走五条总览命令）", () => {
  for (const msg of ["#锄地指令", "#上限与刷新", "#锄地挖矿指令", "#单人采集指令", "#萌新锄地指南", "#锄地技巧收录整合"]) {
    must(!REG.routeQuery.test(msg), `#路线 的正则不该匹配「${msg}」`)
  }
})

check("#锄地指令 与 #锄地挖矿指令 各走各的（都靠 `$` 锚定区分）", () => {
  must(REG.routeMenu.test("#锄地指令"), "#锄地指令 应匹配")
  must(!REG.routeMenu.test("#锄地挖矿指令"), "#锄地指令 不该匹配 #锄地挖矿指令")
  must(REG.routeMining.test("#锄地挖矿指令"), "#锄地挖矿指令 应匹配")
  must(!REG.routeMining.test("#锄地指令"), "#锄地挖矿指令 不该匹配 #锄地指令")
})

check("三个模块都在 MODULES 里，且每个模块的开关命令都 ready", () => {
  must(
    same(MODULES, ["coop", "route", "gacha"]),
    `MODULES 应为 coop/route/gacha，实际 ${MODULES.join("、")}`,
  )
  for (const key of ["coopSwitch", "routeSwitch", "gachaSwitch"]) {
    const c = COMMANDS.find(x => x.key === key)
    must(c?.ready, `${key} 应标记为 ready`)
  }
})

check("每条命令都写了 module，且是 MODULES 或 meta 之一", () => {
  /** `meta` 不在 MODULES 里：帮助与更新是「命令之外」的命令，没有群级开关 */
  const allowed = [...MODULES, "meta"]
  const bad = COMMANDS.filter(c => !allowed.includes(c.module)).map(c => `${c.key}→${c.module}`)
  must(bad.length === 0, `这些命令的 module 字段不对：${bad.join("、")}`)
})

check("命令正则默认以 `^#` 开头；只有 #十连 例外认裸词（2026-12-13 用户定）", () => {
  /**
   * 框架不会替我们补 `#`（只有 `/→#`、`＃`/`井` 两种改写），所以默认必须写 `^#`。
   * 例外只有一条：`十连` 不带 # 也要能触发（用户 2026-12-13 明确要求），
   * 这条规则的裸词范围极窄（整串只有「十连/角色/武器/1/2」），不会误吃闲聊。
   */
  const BARE_OK = new Set(["gachaTen"])
  for (const c of COMMANDS) {
    const src = String(c.reg)
    if (BARE_OK.has(c.key)) {
      must(src.startsWith("/^#?"), `${c.key} 应允许可选 #：${src}`)
      continue
    }
    must(src.startsWith("/^#"), `${c.key} 的正则没有以 ^# 开头：${src}`)
    must(!src.startsWith("/^#?"), `${c.key} 的正则写成了可选 #：${src}`)
  }
  /** 反面：除了白名单，去掉 `#` 之后一个都不该命中 */
  for (const c of COMMANDS) {
    if (BARE_OK.has(c.key)) continue
    const bare = c.cmd.replace(/^#/, "").split(/\s+/)[0]
    must(!c.reg.test(bare), `${c.key} 的正则不该匹配裸词「${bare}」`)
  }
  /** 白名单那条确实认裸词 */
  must(REG.gachaTen.test("十连"), "#十连 的规则应认裸词「十连」")
})

check("更新别名只认整串 #更新罗盘，旧名不复活", () => {
  must(REG.updateSelf.test("#更新罗盘"), "更新别名应匹配「#更新罗盘」")
  /** 旧名 `#更新联机` 在装了 MCSM-Plugin 的机器上会被它的 accept 前缀吞掉，已废弃 */
  for (const msg of ["#更新罗盘 强制", "#更新联机", "#联机更新", "#更新Compass-Plugin", "#更新", "#更新日志"]) {
    must(!REG.updateSelf.test(msg), `更新别名不该匹配「${msg}」`)
  }
})

check("更新别名排在 Atlas 的 ^#(.+)$ 兜底之前（priority 越小越先跑）", () => {
  /**
   * Atlas-Plugin 的 `apps/atlas.js` 有一条 `^#(.+)$` 兜底规则（默认 priority 10000），
   * 更新命令必须先命中，否则会被它接走又不认识，表现为「发出去没反应」。
   */
  const atlasPriority = 10000
  must(UPDATE_PRIORITY < atlasPriority, `UPDATE_PRIORITY（${UPDATE_PRIORITY}）应小于 Atlas 的 ${atlasPriority}`)
  must(UPDATE_PRIORITY < PRIORITY, `更新别名（${UPDATE_PRIORITY}）应比模块命令（${PRIORITY}）更靠前`)
  const inst = new apps.TogetherUpdate()
  must(inst.priority === UPDATE_PRIORITY, `TogetherUpdate.priority 应为 ${UPDATE_PRIORITY}，实际 ${inst.priority}`)
  /** 权限必须是 master：更新会动文件并触发重启 */
  must(inst.rule[0].permission === "master", "更新别名必须是 master 权限")
})

check("模块命令排在所有外部插件的抢占规则之前", () => {
  /**
   * 0.7.0 的回归：`#萌新锄地指南` 曾被 Meta-Plugin 的后缀式规则抢走
   * （`CODEX_SUFFIX_RULE` 匹配一切以「攻略 / 指南」结尾的消息，它用 -100000 抢占）。
   * 框架按 priority 升序派发、命中即 `return`，所以我们必须比下面每一个都小。
   *
   * 这张表是**固定快照**：上游改了抢占值不会让这里自动跟上，
   * 但会在本机实测里重新暴露，比「什么都不盯」强。
   */
  const rivals = [
    ["Meta 攻略/帮助（PREEMPT_PRIORITY）", -100000],
    ["Atlas 快捷入口（atlasShortcut）", -99999],
    ["miao 查询类（App）", 50],
    ["Atlas 兜底 ^#(.+)$", 10000],
  ]
  for (const [name, value] of rivals) {
    must(PRIORITY < value, `模块命令（${PRIORITY}）应排在 ${name}（${value}）之前`)
  }
  /** Axiu 抽卡记录排在最前（-1000000），但它只认 `^#更新抽卡记录$` 一类，与我们的命令不重叠 */
  must(PRIORITY > -1000000, "不该压到 Axiu 抽卡记录（-1000000）之前，那是别人的命令面")
})

await check("本插件目录不是 git 仓库时，更新命令给人话而不是静默", async () => {
  /**
   * 本机 `plugins/Together-Plugin` 确实不是 git 仓库（开发目录另有 .git），
   * 所以这条在真机上会真的走到；桩里没有框架更新模块，但这里先被 `.git` 检查拦住。
   */
  const inst = new apps.TogetherUpdate()
  inst.e = { isGroup: true, group_id: "100000001", user_id: "200000002", self_id: "300000003", msg: "#联机更新", reply: () => {} }
  sent.length = 0
  const out = await inst.updateSelf()
  must(out !== false, "更新命令不该 return false（那会把命令让给别的插件）")
  must(sent.length === 1, `应回一条消息，实际 ${sent.length} 条`)
  must(/不是 git 仓库|找不到框架的更新模块|加载框架更新模块失败/.test(String(sent[0])), `应回人话提示，实际：${sent[0]}`)
})


await check("模块开关关掉后命令放行给别的插件（return false）", async () => {
  const { toggle } = await import("../components/state.js")
  const { readState, writeState } = await import("../components/state.js")
  const state = readState()
  toggle(state, "100000001", "coop", true)
  writeState(state)
  const inst = new apps.TogetherCoop()
  inst.e = { isGroup: true, group_id: "100000001", user_id: "200000002", self_id: "300000003", msg: "#组队 周本" }
  sent.length = 0
  const out = await inst.coopBoard()
  must(out === false, "群开关关掉后应 return false")
  must(sent.length === 0, "关掉后不该回任何消息")
  toggle(readState(), "100000001", "coop", false)
})

await check("帮助 app 在渲染失败时回退成文本而不是一声不响", async () => {
  const inst = new apps.TogetherHelp()
  inst.e = { isGroup: true, group_id: "100000001", user_id: "200000002", self_id: "300000003", msg: "#联机帮助", reply: () => {} }
  /** 桩里没有 renderImg / runtime.render，渲染必失败，正好验降级 */
  sent.length = 0
  const out = await inst.helpSelf()
  must(sent.length >= 1, "渲染失败时应回退成文本")
  must(/联机帮助|联机/.test(String(sent[0])), `回退文本里应含命令说明，实际：${sent[0]}`)
  /** 设计文档 D7：只有真发图才 return true，回退文本时返回 false（不拦后面的插件） */
  must(out === false, `回退文本时应 return false，实际 ${out}`)
})

await check("渲染成功时只发图、且 return true（不再多发一条文本）", async () => {
  const inst = new apps.TogetherHelp()
  const img = { type: "image", file: "base64://stub" }
  inst.e = {
    isGroup: true,
    group_id: "100000001",
    user_id: "200000002",
    self_id: "300000003",
    msg: "#联机帮助",
    /** 桩一个能出图的 runtime，模拟 TRSS 的 retType: "base64" 路径 */
    runtime: { render: async () => img },
    reply: () => {},
  }
  sent.length = 0
  const out = await inst.helpSelf()
  must(out === true, `出图成功应 return true，实际 ${out}`)
  must(sent.length === 1, `应只发一条，实际 ${sent.length} 条`)
  must(Array.isArray(sent[0]) && sent[0][0]?.type === "image", `发的应是图片段，实际 ${JSON.stringify(sent[0])}`)
})

await check("开关命令在私聊里会被拒绝并说明原因", async () => {
  const inst = new apps.TogetherAdmin()
  inst.e = { isGroup: false, user_id: "200000002", self_id: "300000003", msg: "#联机开关" }
  sent.length = 0
  await inst.coopSwitch()
  must(sent.length === 1, `应回一条消息，实际 ${sent.length} 条`)
  must(/请在群里/.test(String(sent[0])), `应提示在群里用，实际：${sent[0]}`)
})

await check("resources/help/help-cfg.js 能单独 import（帮助文案不依赖框架）", async () => {
  const help = await import(pathToFileURL(path.join(pluginRoot, "resources", "help", "help-cfg.js")).href)
  must(typeof help.helpData === "function", "缺 helpData")
  must(typeof help.helpText === "function", "缺 helpText")
  const data = help.helpData()
  must(Array.isArray(data.helpGroup) && data.helpGroup.length > 0, "helpData 的分组是空的")
})

check("定时任务的 fnc 是函数而不是方法名（框架是 await i.fnc() 直接调）", () => {
  /**
   * 框架 `loader.js:570` 写的是 `await i.fnc()`：task 的 `fnc` 必须是函数。
   * 只有 rule 的 `fnc` 才是方法名字符串 —— 这两者写混了，真机启动时不报错，
   * 等到点第一次触发才抛 `i.fnc is not a function`，套件里必须提前钉住。
   */
  const inst = new apps.TogetherCoop()
  const tasks = Array.isArray(inst.task) ? inst.task : [inst.task]
  must(tasks.length > 0, "联机 app 应挂一个定时任务")
  for (const task of tasks) {
    must(typeof task.fnc === "function", `task.fnc 应是函数，实际 ${typeof task.fnc}（${task.name}）`)
    must(typeof task.cron === "string" && task.cron.trim().split(/\s+/).length === 6, `cron 应是六段（秒在最前），实际 ${task.cron}`)
    must(typeof task.name === "string" && task.name.length > 0, "task 应有名字，否则日志里看不出来是谁在跑")
  }
})

check("定时任务的 fnc 不依赖 e（cron 拿不到事件）", () => {
  const inst = new apps.TogetherCoop()
  const tasks = Array.isArray(inst.task) ? inst.task : [inst.task]
  /** 绑定后的函数不接收参数；这里只验签名，不真跑扫描 */
  for (const task of tasks) must(task.fnc.length === 0, `task.fnc 不该声明参数，实际 ${task.fnc.length} 个`)
})

check("高频 cron 一律 log:false，控制台不被「开始处理 / 完成」刷屏", () => {
  /**
   * 框架 `startTask()` 默认按 `mark` 级打两行（loader.js:566 / 572），
   * 每分钟跑的任务一天就是 2880 行。只允许「每天一次」的任务保留日志。
   */
  for (const name of ["TogetherCoop"]) {
    const inst = new apps[name]()
    const tasks = Array.isArray(inst.task) ? inst.task : [inst.task]
    for (const task of tasks) {
      const [sec, minute] = String(task.cron).trim().split(/\s+/)
      /** 秒位是 0 且分位是具体数字 = 每天/每小时最多一次；带 `*` 的都是高频 */
      const highFrequency = sec.includes("*") || minute.includes("*")
      if (highFrequency) must(task.log === false, `${name} 的「${task.name}」是高频 cron（${task.cron}），必须写 log:false`)
    }
  }
})


check("仓库里没有残留的临时/脏文件（data/ 与 config/config.yaml 不入库）", () => {
  const gitignore = fs.readFileSync(path.join(pluginRoot, ".gitignore"), "utf8")
  for (const rule of ["node_modules", "config/config.yaml", "data/", ".test-tmp"]) must(gitignore.includes(rule), `.gitignore 应排除 ${rule}`)
})

await finish()

