import "./env.mjs"
import { createChecker, installFrameworkStubs, makeEvent } from "./_helper.mjs"
import assert from "node:assert/strict"
import { stationary, outcomes, probability, selectBanner, ten, plan, fiveRate } from "../modules/gacha/model.js"
import { config } from "../components/config.js"
import { readUser } from "../modules/gacha/store.js"

const sent = installFrameworkStubs()
const { CompassGacha } = await import("../apps/gacha.js")

const { check, finish } = createChecker("抽卡设计验收")
const char = { pool: "角色", pity: 0, pity4: 0, c: 0, guaranteed: false }
const weapon = { pool: "武器", pity: 79, pity4: 4, fate: 1, guaranteed: true, period: "A", target: 1 }

check("180 抽的明光加权分布和六档显示", () => {
  const p = probability(180, { pool: "角色" })
  assert.deepEqual(p.atLeast.slice(2, 5).map(x => (100 * x).toFixed(3)), ["52.577", "10.511", "1.215"])
  assert.equal(p.average.toFixed(3), "1.644")
  assert.deepEqual(p.tiers, [3, 2, 2, 1, 1])
})

check("小保底约 55%，全部五星约 68.97%", () => {
  const up = stationary.reduce((sum, weight, c) => sum + weight *
    outcomes({ ...char, c }).filter(o => o.hit).reduce((total, o) => total + o.p, 0), 0)
  assert.equal((100 * up).toFixed(2), "55.00")
  assert.equal((100 / (2 - up)).toFixed(2), "68.97")
})

check("角色共享垫抽、大保底与明光计数，大保底不减明光", () => {
  const saved = selectBanner({ ...char, pity: 89, c: 2, guaranteed: true }, "B", 2)
  assert.equal(probability(1, saved).atLeast[1], 1)
  assert.equal(ten(saved, () => .99).next.c, 2)
  assert.equal(ten({ ...saved, guaranteed: false, c: 3 }, () => .99).next.c, 1)
  assert.equal(fiveRate("角色", 90), 1)
  assert.equal(fiveRate("武器", 80), 1)
  assert.ok(Math.abs(fiveRate("角色", 74) - .066) < 1e-12)
})

check("定轨保留、换期和换目标，模拟与概率共享分支", () => {
  assert.equal(probability(1, selectBanner(weapon, "A", 1)).atLeast[1], 1)
  for (const saved of [selectBanner(weapon, "B", 1), selectBanner(weapon, "A", 2)]) {
    assert.deepEqual([saved.pity, saved.pity4, saved.guaranteed, saved.fate], [79, 4, true, 0])
    assert.equal(probability(1, saved).atLeast[1], .5)
    const result = ten(saved, () => .99)
    assert.equal(result.draws[0].hit, false)
    assert.equal(result.next.fate, 1)
    assert.equal(result.next.guaranteed, false)
    assert.equal(probability(1, { ...saved, guaranteed: false }).atLeast[1], .375)
  }
})

check("40 星辉换 8 抽，星尘按余额与当月剩余限额", () => {
  assert.equal(plan({ glitter: 40 }).owned, 8)
  assert.equal(plan({ dust: 750, redeemed: 4 }).shop, 1)
  assert.equal(plan({ dust: 74 }).shop, 0)
  assert.equal(plan({ dust: 750 }).shop, 5)
  assert.equal(plan({ gems: 150, incentive: 10 }).future, 1)
  assert.throws(() => plan({ redeemed: 6 }), RangeError)
})

check("网页固定 10% 样例与模型返还分开计算", () => {
  const budget = plan({ futureGems: 23590, futureWishes: 25 })
  assert.equal(budget.total, 172)
  assert.equal(budget.total + Math.floor(budget.total * .1), 189)
  assert.equal(budget.refund, 13)
})

check("两池同预算、同状态、同结果，模型失败保留预算", () => {
  for (const state of [char, weapon]) {
    const budget = plan({ wishes: 180 }, state)
    assert.deepEqual(budget.result, probability(180, state))
    assert.ok(budget.result.tiers.length + 1 <= 6)
  }
  assert.deepEqual(plan({ wishes: 10 }, char, () => { throw new Error("timeout") }),
    { shop: 0, owned: 10, future: 0, total: 10, result: null })
})

/** 与框架相同，使用插件自己注册的规则和对应 handler。 */
const app = new CompassGacha()
const handler = msg => app.rule.find(rule => new RegExp(rule.reg).test(msg))?.fnc
async function dispatch(msg) {
  app.e = makeEvent({ msg })
  app.e.runtime = { render: async () => Buffer.from("sample") }
  return app[handler(msg)]()
}

await check("实际抽卡入口分流，关闭时全部让行", async () => {
  const enabled = config.gacha.enabled
  config.gacha.enabled = false
  try {
    for (const [fn, messages] of [
      ["gachaSave", ["#攒抽"]],
      ["gachaSaveSettings", ["#攒抽设置", "#攒抽设置 跨度 2"]],
      ["gachaTen", ["#十连", "#十连角色1", "#十连武器2", "#十连2", "#武器十连", "#常驻十连", "#十连常驻", "十连", "#十连武器"]],
      ["gachaProbability", ["#抽卡概率 180", "#抽卡概率"]],
    ]) {
      for (const msg of messages) {
        assert.equal(handler(msg), fn, msg)
        assert.equal(await dispatch(msg), false, msg)
      }
    }
    assert.equal(sent.length, 0)
  } finally {
    config.gacha.enabled = enabled
  }
  for (const msg of ["#单抽3", "#单卡", "#十奖", "##十连", "#百连", "#定轨", "#抽奖", "#抽卡记录",
    "#十连 角色1", "#十连武器3", "#攒抽设置项", "#攒抽记录", "#攒抽 2"]) {
    assert.equal(handler(msg), undefined, msg)
  }
})

await check("参数冲突不出图，裸月份让行，记录原石保留原有粉球", async () => {
  for (const msg of ["#十连12", "#武器十连角色", "#抽卡概率", "#抽卡概率 180 精2", "#攒抽设置 跨度 4", "#粉球2 粉球3"]) {
    assert.equal(await dispatch(msg), true, msg)
  }
  assert.equal(await dispatch("#原石3"), false)
  assert.equal(sent.length, 0)
  await dispatch("#粉球30 星辉40")
  await dispatch("#原石15000")
  assert.equal(readUser(app.userId).pink.粉球, 30)
  assert.equal(readUser(app.userId).pink.原石, 15000)
  await dispatch("#清空星辉")
  assert.equal(readUser(app.userId).pink.星辉, 0)
  assert.equal(readUser(app.userId).pink.原石, 15000)
  assert.equal(sent.length, 3)
  await dispatch("#我的粉球")
  assert.match(sent[3], /可抽 123 次/)
  assert.match(sent[3], /估算，非游戏内保证/)
})

await check("概率页和设置页均经过真实命令入口，设置修改后查看", async () => {
  sent.length = 0
  await dispatch("#抽卡概率 180 2命")
  assert.equal(sent[0][0].type, "image")
  await dispatch("#攒抽设置 跨度 2")
  assert.equal(typeof sent[1], "string")
  assert.equal(readUser(app.userId).save.跨度, 2)
  await dispatch("#攒抽设置")
  assert.equal(sent[2][0].type, "image")
  await dispatch("#攒抽")
  assert.equal(sent[3][0].type, "image")
})

await finish()
