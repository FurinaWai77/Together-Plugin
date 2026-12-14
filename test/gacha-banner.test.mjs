import "./env.mjs"
import assert from "node:assert/strict"
import { createChecker } from "./_helper.mjs"
import { ten } from "../modules/gacha/model.js"
import { currentPool, STANDARD } from "../modules/gacha/pool.js"
import { drawTen } from "../modules/gacha/ten.js"
import { stateOf } from "../modules/gacha/sim-store.js"
import { parseTen } from "../modules/gacha/index.js"

const { check, finish } = createChecker("活动祈愿")
const entry = {
  period: "7.2下半",
  char5: ["兹白", "莉奈娅"],
  char4: ["叶洛亚", "爱诺", "凝光"],
  weapon5: ["朏魄含光", "霜结的誓金枝"],
  weapon4: ["便携动力锯", "测距规", "祭礼剑", "西风长枪", "昭心"],
}

const sequence = (...values) => () => values.shift() ?? 0.99
const initial = pool => stateOf({}, pool)

for (const [pool, rate, up] of [["角色", 0.5, entry.char4], ["武器", 0.75, entry.weapon4]]) {
  check(pool + "池四星按独立概率判 UP，十抽兜底不改变概率", () => {
    const state = { ...initial(pool), pity4: 9, guaranteed: true }
    for (const roll of [0, rate - 1e-8, rate, 0.99]) {
      const { cards, next } = drawTen({ state, entry, random: sequence(0.99, roll) })
      const four = cards.filter(card => card.stars === 4)
      assert.equal(four.length, 1)
      assert.equal(up.includes(four[0].name), roll < rate)
      assert.equal(next.guaranteed4, roll >= rate)
      assert.equal(next.guaranteed, true)
      assert.equal(next.pity4, 9)
    }
  })

  check(pool + "池一次十连内可连续出紫，歪后必 UP，命中后重新判定", () => {
    const state = { ...initial(pool), pity4: 9 }
    const { draws, next } = ten(state, sequence(0.99, 0.99, 0.99, 0, 0.99, 0, 0.99))
    assert.deepEqual(draws.filter(d => d.stars === 4).map(d => d.hit), [false, true, false])
    assert.equal(next.guaranteed4, true)
    assert.equal(next.guaranteed, false)
  })

  check(pool + "池连续十连换期换目标，四星保底跟随新名单", () => {
    const first = drawTen({ state: initial(pool), entry, random: () => 0.99 })
    const later = { ...entry, period: "下期", char4: ["班尼特"], weapon4: ["弓藏"] }
    const second = drawTen({ state: first.next, entry: later, target: 1, random: () => 0.99 })
    const third = drawTen({ state: second.next, entry: later, random: () => 0.99 })
    assert.equal(first.next.guaranteed4, true)
    assert.equal(second.cards[0].name, pool === "角色" ? "班尼特" : "弓藏")
    assert.equal(second.next.guaranteed4, false)
    assert.equal(third.next.guaranteed4, true)
  })

  check(pool + "池碰到五星先出金，四星保底顺延，五星状态不串", () => {
    const state = { ...initial(pool), pity: pool === "角色" ? 89 : 79, pity4: 9, guaranteed4: true }
    const { draws, next } = ten(state, () => 0.99)
    assert.deepEqual(draws.slice(0, 2).map(d => [d.stars, d.hit]), [[5, false], [4, true]])
    assert.deepEqual([next.pity, next.pity4, next.guaranteed4, next.guaranteed], [9, 8, false, true])
  })

  check(pool + "池四星命中率、歪后保底和非 UP 名单（固定种子）", () => {
    let seed = 23
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
    let state = initial(pool)
    let small = 0, hits = 0, forced = 0
    const counts = new Map(up.map(name => [name, 0]))
    // 每次只观察恰好一张紫卡的十连，避免展示排序掩盖抽取先后。
    for (let i = 0; i < 12000; i++) {
      const { cards, next } = drawTen({ state, entry, random })
      const four = cards.filter(card => card.stars === 4)
      if (four.length === 1) {
        const { type, name } = four[0]
        const hit = up.includes(name)
        if (state.guaranteed4) {
          assert.ok(hit, name)
          forced++
        } else {
          small++
          if (hit) hits++
        }
        if (hit) counts.set(name, counts.get(name) + 1)
        else assert.ok(STANDARD[type + "4"].includes(name), name)
        assert.equal(next.guaranteed4, !hit, name)
      }
      state = next
    }
    assert.ok(small > 4000 && forced > 1000)
    assert.ok(Math.abs(hits / small - rate) < 0.03, String(hits / small))
    for (const n of counts.values()) assert.ok(Math.abs(n / (hits + forced) - 1 / up.length) < 0.04)
  })
}

check("武器五星区分另一把 UP 和常驻，换定轨只清命定", () => {
  const state = { ...initial("武器"), pity: 79 }
  for (const roll of [0, 0.375, 0.75]) {
    const { cards, next } = drawTen({ state, entry, random: sequence(0.99, roll) })
    if (roll < 0.75) assert.equal(cards[0].name, entry.weapon5[roll === 0 ? 0 : 1])
    else assert.ok(STANDARD.weapon5.includes(cards[0].name))
    assert.equal(next.guaranteed, roll === 0.75)
    assert.equal(next.fate, roll === 0 ? 0 : 1)
  }
  const saved = { ...state, period: entry.period, target: entry.weapon5[0], fate: 1, guaranteed: true }
  const draw = (banner, target, s = saved) => drawTen({ entry: banner, target, state: s, random: () => 0.99 })
  const reordered = { ...entry, weapon5: [...entry.weapon5].reverse() }
  assert.equal(draw(entry, 0).cards[0].name, entry.weapon5[0])
  assert.equal(draw(reordered, 1).cards[0].name, entry.weapon5[0])
  assert.equal(draw(reordered, 0).cards[0].name, entry.weapon5[0])
  assert.equal(draw({ ...entry, period: "下期" }, 0).cards[0].name, entry.weapon5[1])
  assert.equal(draw(entry, 1).next.target, entry.weapon5[1])
  assert.equal(draw(entry, 0, { ...saved, target: 0 }).cards[0].name, entry.weapon5[0])
})

check("常驻没有四星 UP 状态，不会掉落活动限定武器", () => {
  const result = drawTen({ state: initial("常驻"), entry, random: () => 0.99 })
  assert.equal(result.next.guaranteed4, undefined)
  assert.ok(STANDARD.weapon4.includes(result.cards[0].name))
})

check("拒绝冲突的命令、空名单和不存在的目标", () => {
  for (const msg of ["#十连12", "#角色十连武器", "#十连角色角色", "#常驻十连2"]) assert.equal(parseTen(msg), null, msg)
  const state = initial("角色")
  assert.equal(drawTen({ state, entry: { ...entry, char4: [] } }), null)
  assert.equal(drawTen({ state, entry: { ...entry, char5: ["兹白"] }, target: 1 }), null)
})

await check("只有未来池时暂停，空档用最近结束的一期，名单不重复加权", async () => {
  const now = Date.parse("2026-12-13T00:00:00+08:00")
  const old = { ...entry, version: "7.1", half: "上半", from: "2026-10-01 00:00", to: "2026-10-22 00:00", char4: ["班尼特", " 班尼特 ", "  ", false, "香菱"] }
  const future = { ...entry, version: "7.3", from: "2026-12-16 00:00", to: "2027-01-07 00:00" }
  assert.equal(await currentPool({ now, loader: async () => [future] }), null)
  const last = await currentPool({ now, loader: async () => [future, old] })
  assert.equal(last.period, "7.1上半")
  assert.deepEqual(last.char4, ["班尼特", "香菱"])
})

await check("五星槽位不前移，重复目标或缺另一把武器时不消耗保底", async () => {
  const load = changes => currentPool({
    now: Date.parse("2026-12-13T00:00:00+08:00"),
    loader: async () => [{ ...entry, from: "2026-12-01 00:00", to: "2026-12-15 15:00", ...changes }],
  })
  const state = { ...initial("角色"), pity: 89, guaranteed: true }
  const missing = await load({ char5: [" ", " 莉奈娅 "] })
  assert.equal(drawTen({ state, entry: missing }), null)
  assert.equal(drawTen({ state, entry: missing, target: 1, random: () => .99 }).cards[0].name, "莉奈娅")
  assert.equal(drawTen({ state, entry: await load({ char5: ["兹白", " 兹白"] }) }), null)
  for (const weapon5 of [["一"], ["一", null], [" ", "二"], ["一", "一 "]]) {
    const banner = await load({ weapon5 })
    for (const target of [0, 1]) assert.equal(drawTen({ state: initial("武器"), entry: banner, target }), null)
  }
})

await finish()
