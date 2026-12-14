/**
 * 模拟十连：抽卡、群级次数与状态推进
 *
 * 覆盖抽取、实际命令入口、图片发送和存储。框架接口用桩，文件只写在套件临时目录。
 * 抓的是设计文档 §五 里最容易做错的几条：
 *   - 缺省角色池第 1 个 UP，写 `2` 才抽第二个
 *   - 状态按池隔离：角色共享明光与大小保底，武器单独定轨
 *   - 换期 / 换目标时命定归零（由模型 `selectBanner` 保证，这里只验状态落盘）
 *   - 次数按群、按天，04:00 换日；0 = 不限，没有主人豁免；key 为 `Yz:Compass:gacha:<gid>:<qq>`
 *   - 图片发送成功后才扣次和更新保底；同人同群重复请求只出一图
 */
import { env } from "./env.mjs"
import assert from "node:assert/strict"
import fs from "node:fs"
import { drawTen, summarize } from "../modules/gacha/ten.js"
import {
  SIM_TTL_SECONDS,
  dayKey,
  mutateTenState,
  readTenState,
  remainingOf,
  simFile,
  stateOf,
  tenKey,
  writeTenState,
} from "../modules/gacha/sim-store.js"
import { parseTen } from "../modules/gacha/index.js"
import { currentPool, STANDARD } from "../modules/gacha/pool.js"
import { createChecker, installFrameworkStubs, makeEvent, must } from "./_helper.mjs"

const { check, finish } = createChecker("模拟十连")

const GID = "200000021"
const QQ = "10000021"
/** 固定随机源：给够用，之后一律 0.99（不出五星） */
const seeded = values => {
  const pool = [...values]
  return () => (pool.length ? pool.shift() : 0.99)
}
const ENTRY = {
  period: "7.2下半",
  char5: ["瓦雷莎", "恰斯卡"],
  char4: ["伊法", "伊安珊"],
  weapon5: ["溢彩心念", "星鹫赤羽"],
  weapon4: ["弥坚骨", "硕果钩"],
}

const clean = () => fs.rmSync(simFile(GID), { force: true })

check("命令解析：缺省角色池第 1 个 UP", () => {
  assert.deepEqual(parseTen("#十连"), { pool: "角色", target: 0 })
  assert.deepEqual(parseTen("十连"), { pool: "角色", target: 0 })
  assert.deepEqual(parseTen("十连武器1"), { pool: "武器", target: 0 })
  /** 所有写法都能不带 # */
  assert.deepEqual(parseTen("武器十连"), { pool: "武器", target: 0 })
  assert.deepEqual(parseTen("常驻十连"), { pool: "常驻", target: 0 })
  assert.deepEqual(parseTen("十连2"), { pool: "角色", target: 1 })
  /** 武器 / 常驻 可以在「十连」两侧任意位置（照 genshin 插件） */
  assert.deepEqual(parseTen("#武器十连"), { pool: "武器", target: 0 })
  assert.deepEqual(parseTen("#武器池十连"), { pool: "武器", target: 0 })
  assert.deepEqual(parseTen("#十连武器2"), { pool: "武器", target: 1 })
  assert.deepEqual(parseTen("#常驻十连"), { pool: "常驻", target: 0 })
  assert.deepEqual(parseTen("#十连常驻"), { pool: "常驻", target: 0 })
  assert.deepEqual(parseTen("#十连角色1"), { pool: "角色", target: 0 })
  assert.deepEqual(parseTen("#十连角色2"), { pool: "角色", target: 1 })
  assert.deepEqual(parseTen("#十连武器2"), { pool: "武器", target: 1 })
  must(parseTen("#十连武器3") === null, "只认 1 / 2")
  must(parseTen("#十连 角色") === null, "带空格不是我们的写法")
  must(parseTen("#组队") === null, "别的命令不该命中")
})

check("出五星：命中目标时给目标名，未命中给常驻", () => {
  const first = drawTen({
    state: { pool: "角色", pity: 0, pity4: 0, c: 0, guaranteed: false },
    entry: ENTRY,
    target: 0,
    random: seeded([0, 0, 0, 0, 0, 0]),
  })
  must(first.cards[0].stars === 5 && first.cards[0].name === "瓦雷莎", `首个应为瓦雷莎，实际 ${JSON.stringify(first.cards[0])}`)

  /** 小保底歪了：`random` 落到第三档，给常驻角色 */
  const miss = drawTen({
    state: { pool: "角色", pity: 0, pity4: 0, c: 0, guaranteed: false },
    entry: ENTRY,
    target: 0,
    random: seeded([0, 0.9]),
  })
  must(miss.cards[0].stars === 5, "应出一张五星")
  must(!ENTRY.char5.includes(miss.cards[0].name), `未命中时应给常驻角色，实际 ${miss.cards[0].name}`)
})

check("武器池：命中第二把定轨后清空命定值", () => {
  const target = drawTen({
    state: { pool: "武器", pity: 0, pity4: 0, fate: 0, guaranteed: false },
    entry: ENTRY,
    target: 1,
    random: seeded([0, 0, 0, 0, 0, 0]),
  })
  must(target.cards[0].name === "星鹫赤羽", `应命中第 2 把，实际 ${target.cards[0].name}`)
  must(target.next.fate === 0, "命中定轨应清空命定")
})

check("概览：五星计数与名字", () => {
  const summary = summarize([
    { stars: 5, name: "瓦雷莎" },
    { stars: 5, name: "琴" },
    { stars: 4, name: "伊法" },
  ])
  must(summary.five === 2 && summary.four === 1, "计数不对")
  assert.deepEqual(summary.fiveNames, ["瓦雷莎", "琴"])
})

check("常驻池：五星 50/50 角色/武器，无 UP、无明光、无定轨", () => {
  /**
   * 常驻池用「垫到 90 抽」保证第一抽出五星，避免依赖随机序列前几位；
   * 抽取阶段共 18 次随机（1 次五星判定 + 8×2 + 1 次短路的四星判定），之后才轮到五星的「光效 / 角色还是武器 / 名字」。
   */
  const drawWithSide = side => {
    let n = 0
    return () => {
      n += 1
      if (n === 20) return side
      return 0.99
    }
  }

  const role = drawTen({ state: { pool: "常驻", pity: 89, pity4: 0 }, target: 0, random: drawWithSide(0.1) })
  const roleFive = role.cards.find(card => card.stars === 5)
  must(roleFive, "垫满应出五星")
  must(roleFive.type === "role", `角色侧应出角色，实际 ${roleFive.type}`)
  must(!("c" in role.next) && !("fate" in role.next), "常驻不该有明光/命定状态")
  must(role.next.pool === "常驻", "状态池别应记成常驻")

  const weapon = drawTen({ state: { pool: "常驻", pity: 89, pity4: 0 }, target: 0, random: drawWithSide(0.9) })
  must(weapon.cards.find(card => card.stars === 5).type === "weapon", "武器侧应出武器")
})

check("常驻名单齐全，四星从常驻池抽", () => {
  must(STANDARD.role5.length >= 7, "常驻五星角色名单偏少")
  must(STANDARD.weapon5.length >= 8, "常驻五星武器名单偏少")
  must(STANDARD.role4.length >= 30, "常驻四星角色名单偏少")
  must(STANDARD.weapon4.length >= 15, "常驻四星武器名单偏少")
  must(STANDARD.weapon3.length >= 10, "三星武器名单偏少")

  /** 常驻十连的每个名字都应来自常驻名单 */
  const all = new Set([...STANDARD.role5, ...STANDARD.weapon5, ...STANDARD.role4, ...STANDARD.weapon4, ...STANDARD.weapon3])
  const { cards } = drawTen({ state: { pool: "常驻", pity: 0, pity4: 0 }, target: 0 })
  for (const card of cards) must(all.has(card.name), `「${card.name}」不在常驻名单里`)
})

await check("当期空档回落到已结束的最近一期", async () => {
  const old = [{ version: "9.9", half: "上半", from: "2020-01-01 00:00:00", to: "2020-01-20 00:00:00", char5: ["旧角色"], char4: [], weapon5: ["旧武器", "旧武器2"], weapon4: [] }]
  const pool = await currentPool({ loader: async () => old, now: Date.parse("2026-12-13T00:00:00+08:00") })
  must(pool, "无当期时应回落到最近一期")
  must(pool.period.includes("9.9"), `应回落到 9.9，实际 ${pool.period}`)
})

check("次数：按群、按天，0 = 不限，无主人豁免", () => {
  must(remainingOf({ count: 0 }, 1) === 1, "每天 1 次，未用应剩 1")
  must(remainingOf({ count: 1 }, 1) === 0, "用完应为 0")
  must(remainingOf({ count: 2 }, 5) === 3, "5 次用掉 2 次应剩 3")
  must(remainingOf({ count: 9 }, 5) === 0, "超用不应变负")
  must(remainingOf({ count: 3 }, 0) === Infinity, "0 表示不限")
})

check("换日：04:00 之后才清零，保底状态保留", () => {
  /** 2026-12-13 00:30 +08:00 仍算 12 号 */
  const before = Date.parse("2026-12-13T00:30:00+08:00")
  const after = Date.parse("2026-12-13T04:30:00+08:00")
  must(dayKey(before) === "2026-12-12", `凌晨应算前一天，实际 ${dayKey(before)}`)
  must(dayKey(after) === "2026-12-13", `4 点后应算新一天，实际 ${dayKey(after)}`)
})

await check("存储：Redis 优先，key 带群与人是 14 天 TTL", async () => {
  clean()
  const calls = []
  const store = new Map()
  globalThis.redis = {
    get: async key => store.get(key) ?? null,
    setEx: async (key, ttl, value) => {
      calls.push({ key, ttl })
      store.set(key, value)
    },
  }
  try {
    const before = await readTenState(GID, QQ)
    must(before.count === 0, "新用户次数应为 0")

    await mutateTenState(GID, QQ, saved => {
      saved.count = 1
      saved.state.角色 = { pool: "角色", pity: 20, pity4: 2, c: 1, guaranteed: false, guaranteed4: true }
      return saved
    })

    must(calls.length === 1, `应写一次 Redis，实际 ${calls.length}`)
    must(calls[0].key === tenKey(GID, QQ), `key 不对：${calls[0].key}`)
    assert.equal(SIM_TTL_SECONDS, 14 * 86400)
    assert.equal(calls[0].ttl, SIM_TTL_SECONDS)
    must(tenKey("1", "2") === "Yz:Compass:gacha:1:2", "key 形态不对")

    const saved = await readTenState(GID, QQ)
    must(saved.count === 1, "次数应写入")
    must(saved.state.角色.pity === 20, "角色保底应写入")
    assert.equal(saved.state.角色.guaranteed4, true)
    must(!fs.existsSync(simFile(GID)), "Redis 在场时不该落文件")
  } finally {
    delete globalThis.redis
  }
})

await check("存储回落：没有 Redis 时写文件，跨日只清次数", async () => {
  clean()
  const before = await readTenState(GID, QQ)
  must(before.count === 0 && Object.keys(before.state).length === 0, "空状态")
  must(!fs.existsSync(simFile(GID)), "只读不该落盘")

  await mutateTenState(GID, QQ, saved => {
    saved.count = 3
    saved.state.角色 = { pool: "角色", pity: 20, pity4: 2, c: 1, guaranteed: false, guaranteed4: true }
    return saved
  })
  must(fs.existsSync(simFile(GID)), "没有 Redis 时应写文件")

  const saved = await readTenState(GID, QQ)
  must(saved.count === 3, "次数应写入")
  must(saved.state.角色.pity === 20, "角色保底应写入")

  /** 上海时间 03:59:59 写入，一秒后应只重置次数。 */
  const last = Date.parse("2026-12-13T03:59:59+08:00")
  await writeTenState(GID, QQ, { ...saved, day: dayKey(last), count: 4 }, last)
  assert.equal((await readTenState(GID, QQ, last)).count, 4)
  const refreshed = await readTenState(GID, QQ, last + 1000)
  assert.deepEqual(refreshed.state, saved.state)
  must(refreshed.count === 0, "跨日次数应清零")
  must(refreshed.state.角色.pity === 20, "跨日不该清保底")

  /** 状态按池隔离：某池没存过时给该池的初始状态 */
  const weapon = stateOf(refreshed.state, "武器")
  must(weapon.pool === "武器" && weapon.fate === 0 && weapon.c === undefined, "武器初始状态不对")
  const role = stateOf(refreshed.state, "角色")
  must(role.c === 1, "已存过的角色状态应原样返回")
  const permanent = stateOf({}, "常驻")
  must(permanent.pool === "常驻" && !("c" in permanent) && !("fate" in permanent), "常驻初始状态不对")

  clean()
})

await check("文件档按每人的最后写入计 14 天，读取不续期，旧档首次重写后开始计时", async () => {
  const group = "200000027", other = "10000027"
  const start = Date.parse("2026-12-13T10:52:01+08:00")
  const ttl = 14 * 86400000
  const state = { 角色: { pity: 36, pity4: 8, guaranteed4: true } }
  const user = { day: dayKey(start), count: 1, state }
  await writeTenState(group, QQ, user, start)
  assert.deepEqual(await readTenState(group, QQ, start), user)

  // 同一个群文件中的另一人稍后续期，不能顺带延长前一人的保底。
  await writeTenState(group, other, user, start)
  await writeTenState(group, other, user, start + 1000)
  const end = start + ttl
  assert.deepEqual((await readTenState(group, QQ, end - 1)).state, state)
  assert.deepEqual(await readTenState(group, QQ, end), { day: dayKey(end), count: 0, state: {} })
  assert.deepEqual((await readTenState(group, other, end)).state, state)
  assert.deepEqual((await readTenState(group, other, end + 1000)).state, {})

  // 老版本的群文件只有游戏日，不能用它猜测最后写入的时刻。
  fs.writeFileSync(simFile(group), JSON.stringify({ schema: 1, group, users: { [QQ]: user } }))
  const old = await readTenState(group, QQ, end)
  assert.deepEqual(old, { day: dayKey(end), count: 0, state })
  await writeTenState(group, QQ, old, end)
  assert.deepEqual((await readTenState(group, QQ, end + ttl)).state, {})
})

installFrameworkStubs()
const { CompassGacha } = await import("../apps/gacha.js")
const failure = "图片没发出来，请稍后再试。"

/** 走真实消息入口，固定随机源到第十抽才出唯一四星，未触发保证时必歪。 */
async function drawAtPity(msg) {
  const random = Math.random
  try {
    Math.random = () => 0.99
    assert.equal(await msg.run(), true)
  } finally {
    Math.random = random
  }
  const four = msg.boards[0].cards.filter(card => card.star === 4)
  assert.equal(four.length, 1)
  return four[0].name
}

/** 模拟 miao 提供的卡池文件，实际加载器、状态读写和命令入口都照常运行。 */
function useBanner(name, changes = {}) {
  process.env.COMPASS_BOT_ROOT = env.sub(name)
  const dir = env.sub(name + "/plugins/miao-plugin/resources/meta-gs/info")
  const active = { ...ENTRY, version: "7.2", half: "下半", from: "2020-01-01 00:00:00", to: "2099-12-31 23:59:59", ...changes }
  fs.writeFileSync(dir + "/pool.js", "export const poolDetail = " + JSON.stringify([active]))
}

function message(msg, groupId = GID, userId = QQ) {
  const app = new CompassGacha()
  app.e = makeEvent({ msg, groupId, userId })
  const replies = [], boards = []
  app.e.runtime = { render: async (plugin, tpl, data) => {
    boards.push(data)
    return Buffer.from("sample")
  } }
  app.reply = result => {
    replies.push(result)
    return { message_id: replies.length }
  }
  const rule = app.rule.find(r => new RegExp(r.reg).test(msg))
  assert.equal(rule?.fnc, "gachaTen")
  return { app, boards, replies, run: () => app[rule.fnc]() }
}

await check("选中的四星名单或第二个 UP 缺失时不抽，另一个池仍可用", async () => {
  useBanner("missing", { char4: [] })
  const role = message("#十连")
  assert.equal(await role.run(), true)
  assert.equal(role.boards.length, 0)
  assert.equal(role.replies.length, 1)
  assert.match(role.replies[0], /卡池|四星/)
  assert.equal(fs.existsSync(simFile(GID)), false)

  const weapon = message("#十连武器")
  await weapon.run()
  assert.equal(weapon.replies[0][0].type, "image")
  assert.equal((await readTenState(GID, QQ)).count, 1)

  clean()
  useBanner("single", { char5: [ENTRY.char5[0]], weapon5: [ENTRY.weapon5[0]] })
  for (const command of ["#十连2", "#武器十连"]) {
    const incomplete = message(command)
    assert.equal(await incomplete.run(), true)
    assert.equal(incomplete.boards.length, 0)
    assert.equal(incomplete.replies.length, 1)
    assert.match(incomplete.replies[0], /卡池|UP/)
    assert.equal(fs.existsSync(simFile(GID)), false)
  }
})

await check("出图失败、框架只返回 true 或图片被拒，次数和保底不变", async () => {
  clean()
  useBanner("valid")
  const saved = await writeTenState(GID, QQ, { count: 0, state: { 角色: { pool: "角色", pity: 50, pity4: 4, c: 1, guaranteed4: true } } })
  for (const result of [null, true]) {
    const { app, replies, run } = message("#十连")
    app.e.runtime.render = async () => result
    assert.equal(await run(), true)
    assert.deepEqual(replies, [failure])
    assert.deepEqual(await readTenState(GID, QQ), saved)
  }
  const { app, replies, run } = message("#十连")
  app.reply = msg => {
    replies.push(msg)
    return Array.isArray(msg) ? { error: ["发送失败"] } : true
  }
  assert.equal(await run(), true)
  assert.equal(replies.length, 2)
  assert.equal(replies[0][0].type, "image")
  assert.equal(replies[1], failure)
  assert.deepEqual(await readTenState(GID, QQ), saved)
})

await check("同群同人最后一次只发一图，不同人、不同群可同时抽，三池共用额度", async () => {
  clean()
  useBanner("concurrent")
  const owner = message("#十连武器2")
  const duplicate = message("#十连")
  const other = message("#常驻十连", GID, "10000022")
  const elsewhere = message("#十连", "200000022", QQ)
  await Promise.all([owner.run(), duplicate.run(), other.run(), elsewhere.run()])
  assert.deepEqual(duplicate.replies, [])
  assert.equal(duplicate.boards.length, 0)
  for (const msg of [owner, other, elsewhere]) {
    assert.equal(msg.replies.length, 1)
    assert.equal(msg.replies[0][0].type, "image")
    assert.equal(msg.boards[0].cards.length, 10)
    assert.equal((await readTenState(msg.app.groupId, msg.app.userId)).count, 1)
  }
  const saved = await readTenState(GID, QQ)
  assert.equal(saved.state.武器.target, ENTRY.weapon5[1])
  assert.equal(saved.state.武器.period, ENTRY.period)
  assert.deepEqual(Object.keys((await readTenState(GID, "10000022")).state), ["常驻"])
  assert.deepEqual(Object.keys((await readTenState("200000022", QQ)).state), ["角色"])
  await duplicate.run()
  assert.deepEqual(duplicate.replies, ["今天没球了，抽抽你的"])
  assert.deepEqual(await readTenState(GID, QQ), saved)
})

await check("上轮四星歪了，跨日切换角色池仍必出当期 UP，成功发送后才解除保证", async () => {
  clean()
  useBanner("new-period")
  const yesterday = Date.now() - 86400000
  const role = { pool: "角色", period: "7.2上半", target: 0, pity: 10, pity4: 0, c: 1, guaranteed: true, guaranteed4: true }
  await writeTenState(GID, QQ, { count: 1, day: dayKey(yesterday), state: { 角色: role } }, yesterday)
  const next = message("#十连2")
  assert.ok(ENTRY.char4.includes(await drawAtPity(next)))
  const saved = await readTenState(GID, QQ)
  assert.equal(saved.count, 1)
  assert.equal(saved.state.角色.guaranteed4, false)
  assert.equal(saved.state.角色.guaranteed, true)
  assert.equal(saved.state.角色.c, 1)
  assert.equal(saved.state.角色.pity, 20)
})

await check("旧武器档保留同一期同定轨的命定值，补记武器名与四星保底", async () => {
  clean()
  useBanner("legacy")
  const weapon = { pool: "武器", period: ENTRY.period, target: 1, pity: 12, pity4: 0, fate: 1, guaranteed: true }
  await writeTenState(GID, QQ, { count: 0, state: { 武器: weapon } })
  const name = await drawAtPity(message("#十连武器2"))
  assert.ok(!ENTRY.weapon4.includes(name))
  const saved = (await readTenState(GID, QQ)).state.武器
  assert.equal(saved.target, ENTRY.weapon5[1])
  assert.equal(saved.fate, 1)
  assert.equal(saved.guaranteed, true)
  assert.equal(saved.guaranteed4, true)
  assert.equal(saved.pity, 22)
})

await check("发图后写盘失败只暂停本群该用户，不能直接按旧档再抽", async () => {
  const group = "200000023"
  const first = message("#常驻十连", group)
  /** 用同名目录挡住原子写的临时文件，触发真实文件系统错误。 */
  const blocked = simFile(group) + "." + process.pid + ".tmp"
  fs.mkdirSync(blocked, { recursive: true })
  try {
    assert.equal(await writeTenState(group, QQ, { count: 1, state: {} }), null)
    assert.equal(await first.run(), true)
    assert.equal(first.replies.length, 1)
    assert.equal(first.replies[0][0].type, "image")
    assert.equal(fs.existsSync(simFile(group)), false)
  } finally {
    fs.rmdirSync(blocked)
  }

  const retry = message("#常驻十连", group)
  assert.equal(await retry.run(), true)
  assert.equal(retry.boards.length, 0)
  assert.equal(retry.replies.length, 1)
  assert.match(retry.replies[0], /暂停|核对|存档/)
  assert.equal((await readTenState(group, QQ)).count, 0)

  for (const ok of [message("#常驻十连", group, "10000023"), message("#常驻十连", "200000024")]) {
    await ok.run()
    assert.equal(ok.replies[0][0].type, "image")
    assert.equal((await readTenState(ok.app.groupId, ok.app.userId)).count, 1)
  }
})

await check("Redis 读失败不能借用旧文件继续抽，过期键按新档处理", async () => {
  const group = "200000025"
  const old = await writeTenState(group, QQ, { day: dayKey(), count: 1, state: {} })
  globalThis.redis = {
    get: async () => { throw new Error("读取中断") },
    setEx: async () => {},
  }
  try {
    await assert.rejects(readTenState(group, QQ), /读取中断/)
    const req = message("#常驻十连", group)
    await req.run()
    assert.equal(req.boards.length, 0)
    assert.equal(typeof req.replies[0], "string")
    globalThis.redis.get = async () => null
    assert.equal((await readTenState(group, QQ)).count, 0)
  } finally {
    delete globalThis.redis
  }
  assert.deepEqual(await readTenState(group, QQ), old)
})

await check("Redis 写失败不另存文件，也不能沿用旧保底重复抽", async () => {
  const group = "200000026"
  const old = { day: dayKey(), count: 0, state: { 常驻: { pity: 11, pity4: 3 } } }
  globalThis.redis = {
    get: async () => JSON.stringify(old),
    setEx: async () => { throw new Error("写入中断") },
  }
  try {
    assert.equal(await writeTenState(group, QQ, { ...old, count: 1 }), null)
    const first = message("#常驻十连", group)
    await first.run()
    assert.equal(first.replies.length, 1)
    assert.equal(first.replies[0][0].type, "image")
    assert.equal(fs.existsSync(simFile(group)), false)
    const retry = message("#常驻十连", group)
    await retry.run()
    assert.equal(retry.boards.length, 0)
    assert.match(retry.replies[0], /暂停|核对|存档/)
  } finally {
    delete globalThis.redis
  }
})

await finish()
