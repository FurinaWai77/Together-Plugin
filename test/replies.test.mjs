import "./env.mjs"
import assert from "node:assert/strict"
import { createChecker, installFrameworkStubs, makeEvent } from "./_helper.mjs"
import { config } from "../components/config.js"
import { helpText } from "../resources/help/help-cfg.js"
import { TPL, renderImageOnly } from "../components/render.js"

const { check, finish } = createChecker("群聊回执")
const sent = installFrameworkStubs()
const { AppBase, ValidationError } = await import("../components/base.js")
const { TogetherAdmin } = await import("../apps/admin.js")
const { TogetherCoop } = await import("../apps/coop.js")

await check("异常只在日志里保留原文", async () => {
  const app = new AppBase()
  const logs = []
  globalThis.logger.error = line => logs.push(line)
  await app.safe(() => { throw new Error("ENOENT /mock/private/item") })
  assert.equal(sent.pop(), "这次没处理成功，请稍后再试。如果一直这样，请告诉机器人主人。")
  assert.match(logs[0], /ENOENT/)
})

await check("参数错误给出用法，仅记 debug", async () => {
  const app = new AppBase()
  const levels = []
  for (const level of ["debug", "info"]) globalThis.logger[level] = () => levels.push(level)
  await app.safe(() => { throw new ValidationError("请填写队伍编号") })
  assert.equal(sent.pop(), "请填写队伍编号")
  assert.deepEqual(levels, ["debug"])
})

await check("帮助和群开关回执不显示框架命令或配置键", async () => {
  assert.match(helpText(), /更新本插件（仅主人）/)
  const app = new TogetherAdmin()
  app.e = makeEvent({ groupId: "200000009" })
  for (const [key, label] of [["coop", "启用联机"], ["route", "启用路线查询"], ["gacha", "启用抽卡"]]) {
    config[key].enabled = false
    await app.switchModule(key)
    config[key].enabled = true
    const reply = sent.pop()
    assert.ok(reply.includes(label))
    assert.doesNotMatch(reply, /\.enabled/)
  }
})

await check("两人开队、加入、看板、交接及解散，每条只回复一次", async () => {
  const app = new TogetherCoop()
  const a = "10000003", b = "10000004"
  async function dispatch(userId, msg) {
    const before = sent.length
    app.e = makeEvent({ groupId: "200000001", userId, msg })
    app.e.runtime = { render: async (plugin, tpl, data) => {
      assert.equal(tpl, TPL.coop)
      assert.ok(JSON.stringify(data).includes("周本"))
      return Buffer.from("sample")
    } }
    const rule = app.rule.find(r => new RegExp(r.reg).test(msg))
    assert.ok(await app[rule.fnc]())
    assert.equal(sent.length, before + 1)
    return sent.at(-1)
  }
  assert.match(await dispatch(a, "#组队 周本"), /已开队 #1「周本」/)
  assert.match(await dispatch(b, "#上车 1"), /已上 #1「周本」（2\/4）/)
  assert.equal((await dispatch(a, "#组队"))[0].type, "image")
  assert.match(await dispatch(a, "#下车 1"), /车头顺延.*0004/)
  assert.match(await dispatch(b, "#下车 1"), /已自动解散/)
})

await check("仅图片出口成功发一张，失败仅给提示，不回显数据", async () => {
  const app = new AppBase()
  const e = makeEvent()
  const send = () => renderImageOnly(app, e, TPL.help, () => ({ value: "敏感示例" }))
  e.runtime = { render: async () => Buffer.from("sample") }
  assert.equal(await send(), true)
  assert.equal(sent.pop()[0].type, "image")
  for (const fail of [null, true]) {
    e.runtime.render = async () => fail
    assert.equal(await send(), false)
    assert.equal(sent.pop(), "图片没发出来，请稍后再试。")
  }
  e.runtime.render = async () => Buffer.from("sample")
  for (const failure of [false, { error: ["send failed"] }]) {
    const calls = []
    app.reply = msg => { calls.push(msg); return failure }
    assert.equal(await send(), false)
    assert.equal(calls.length, 2)
    assert.equal(calls[1], "图片没发出来，请稍后再试。")
  }
})
await finish()
