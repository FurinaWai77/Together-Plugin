import "./env.mjs"
import { createChecker } from "./_helper.mjs"
import assert from "node:assert/strict"
import { stationary, outcomes, probability, selectBanner, ten, plan, fiveRate } from "../modules/gacha/model.js"
import { classify, requestTen } from "./gacha-contract.mjs"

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
  assert.notEqual(budget.refund, 17)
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

check("离线命令按设计分流，关闭时全部让行", () => {
  for (const [msg, expected] of [
    ["#攒抽", "攒抽"], ["#攒抽设置", "攒抽设置"], ["#攒抽设置 跨度 2", "攒抽设置"],
    ["#十连", "ten"], ["#十连角色1", "ten"], ["#十连武器2", "ten"], ["#十连2", "ten"],
    /** 0.11.0：武器 / 常驻 / 池 可以写在两侧，也可以不带 # */
    ["#武器十连", "ten"], ["#常驻十连", "ten"], ["#十连常驻", "ten"], ["十连", "ten"], ["#十连武器", "ten"],
    ["#抽卡概率 180", "抽卡概率"], ["#抽卡概率", true],
  ]) {
    assert.equal(classify(msg, true), expected, msg)
    assert.equal(classify(msg, false), false)
  }
  for (const msg of ["#单抽3", "#单卡", "#十奖", "##十连", "#百连", "#定轨", "#抽奖", "#抽卡记录",
    "#十连 角色1", "#十连武器3", "#攒抽设置项", "#攒抽记录", "#攒抽 2"]) {
    for (const enabled of [false, true]) assert.equal(classify(msg, enabled), false)
  }
})

await check("最后一次并发请求只发一图、只扣一次、只推进十抽", async () => {
  const account = { key: "g/u", remaining: 1, state: char }
  let images = 0
  const send = async draws => { assert.equal(draws.length, 10); images++; return true }
  const run = () => requestTen(account, send, () => .99)
  assert.deepEqual(await Promise.all([run(), run()]), [true, false])
  assert.deepEqual([images, account.remaining, account.state.pity], [1, 0, 10])
})

await check("发送失败，次数和保底不动，允许再次请求", async () => {
  const account = { key: "g/u", remaining: 1, state: char }
  assert.equal(await requestTen(account, async () => false, () => .99), false)
  assert.equal(account.state, char)
  assert.equal(account.remaining, 1)
  assert.ok(await requestTen(account, async () => true, () => .99))
})

await finish()
