/**
 * 转发守卫：@ 了别人的消息一律不接
 *
 * 群里 `@路线查询bot  /上限与刷新` 的用法会撞进本插件：框架 `lib/plugins/loader.js` 的
 * `dealText()`（配置项 `bot["/→#"]`）把消息开头的 `/` 换成 `#`，`e.msg` 于是变成
 * `#上限与刷新` —— 与本插件自己的命令一字不差，优先级又排在所有插件之前，
 * 结果是把发给别的 bot 的消息抢先答了。
 *
 * 框架在 `dealEvent()` 里把「@了别人」记进 `e.at`、把「@了本 bot」记进 `e.atBot`。
 * 本套件钉住：`e.at` 指向别人时 handler 必须 `return false` 且一条消息都不发。
 */
import "./env.mjs"
import { pathToFileURL } from "node:url"
import { createChecker, installFrameworkStubs, makeEvent, must, pluginRoot } from "./_helper.mjs"

/** 桩必须在 import 插件代码之前装好（`components/base.js` 求值时就要抓 `globalThis.plugin`） */
const sent = installFrameworkStubs()

const { check, finish } = createChecker("转发守卫")

const load = rel => import(pathToFileURL(`${pluginRoot}/${rel}`).href)

const apps = (await load("index.js")).apps ?? {}

/** 本 bot 自己的 QQ（`makeEvent` 默认值） */
const SELF_ID = "300000003"
/** 群里另一个机器人（路线查询 bot 的真实号） */
const OTHER_BOT = "2854209544"

/** 从五个 app 里挑出「能直接喂事件跑」的 rule：跳过 master 权限的，避免桩里没有 isMaster */
const runnable = []
for (const [name, AppClass] of Object.entries(apps)) {
  for (const rule of new AppClass().rule) {
    if (rule.permission === "master") continue
    if (typeof rule.reg !== "string" && !(rule.reg instanceof RegExp)) continue
    runnable.push({ name, fnc: rule.fnc })
  }
}

/**
 * 跑一次 handler
 *
 * `safe()` 是异步的，必须 await；返回 `false` 才算「让出去了」。
 * 事件里的 `msg` 直接写成框架 `dealText()` 之后的形态（`/` 已经变成 `#`）。
 */
async function run(fnc, event) {
  sent.length = 0
  const inst = new (Object.values(apps).find(A => typeof A.prototype?.[fnc] === "function"))()
  Object.assign(inst, { e: event })
  const out = await inst[fnc]()
  return { out, replied: sent.length }
}

check("五个 app 的 handler 都挂了转发守卫（至少 13 个可运行入口）", () => {
  must(runnable.length >= 13, `可运行的入口只有 ${runnable.length} 个，取样不足`)
})

await check("被 @ 的是别的 bot：所有命令都不接、也不回消息", async () => {
  /** 框架 `dealText()` 之后的真实形态：`@2854209544 /单人采集指令` → `#单人采集指令` */
  const samples = ["#单人采集指令", "#上限与刷新", "#锄地挖矿指令", "#联机帮助", "#组队", "#组队结束 1", "#锄地指令"]
  for (const { name, fnc } of runnable) {
    for (const msg of samples) {
      const e = makeEvent({ msg, selfId: SELF_ID })
      e.at = OTHER_BOT
      const { out, replied } = await run(fnc, e)
      must(out === false, `${name}.${fnc} 收到「${msg}」（@${OTHER_BOT}）应 return false，实际 ${String(out)}`)
      must(replied === 0, `${name}.${fnc} 收到「${msg}」（@${OTHER_BOT}）不该回消息，实际发了 ${replied} 条`)
    }
  }
})

await check("被 @ 的是本 bot：守卫放行，命令照常处理", async () => {
  /**
   * 只验守卫本身：`RouteGather` 会出图，图档不在盘上时回同源文本，
   * 两者都算「处理了」—— 关键是**不能**返回 false。
   */
  const RouteGather = apps.CompassRoute
  const inst = new RouteGather()
  sent.length = 0
  Object.assign(inst, { e: Object.assign(makeEvent({ msg: "#单人采集指令", selfId: SELF_ID }), { atBot: true }) })
  await inst.routeGather()
  must(inst.forOther === false, "@本 bot 时守卫不该拦")
  must(sent.length > 0, "@本 bot 时至少应回一条消息（图或同源文本）")
})

await check("没有 @ 任何人的普通命令：守卫不误伤", async () => {
  for (const { name, fnc } of runnable) {
    const inst = new (Object.values(apps).find(A => typeof A.prototype?.[fnc] === "function"))()
    Object.assign(inst, { e: makeEvent({ msg: "#随便什么", selfId: SELF_ID }) })
    must(inst.forOther === false, `${name}.${fnc} 在没有 at 时不该判定为「发给别人」`)
  }
})

await check("私聊里的消息：守卫不误伤（私聊没有 at）", async () => {
  const inst = new apps.CompassHelp()
  Object.assign(inst, { e: makeEvent({ msg: "#联机帮助", isGroup: false, selfId: SELF_ID }) })
  must(inst.forOther === false, "私聊不该被判定为「发给别人」")
})

await check("`e.at` 是数组（多 at 的适配器形状）时也能判定", async () => {
  const inst = new apps.CompassHelp()

  Object.assign(inst, { e: Object.assign(makeEvent({ msg: "#联机帮助", selfId: SELF_ID }), { at: [OTHER_BOT] }) })
  must(inst.forOther === true, "at 数组里是别人时应判定为「发给别人」")

  Object.assign(inst, { e: Object.assign(makeEvent({ msg: "#联机帮助", selfId: SELF_ID }), { at: [SELF_ID, OTHER_BOT] }) })
  must(inst.forOther === true, "at 数组里混着别人时仍应让出去")

  Object.assign(inst, { e: Object.assign(makeEvent({ msg: "#联机帮助", selfId: SELF_ID }), { at: [SELF_ID] }) })
  must(inst.forOther === false, "at 数组里只有自己时不该让出去")
})

await finish()
