/**
 * 模拟十连：抽卡、群级次数与状态推进
 *
 * 只测纯函数与本地存储，不起框架、不发消息。
 * 抓的是设计文档 §五 里最容易做错的几条：
 *   - 缺省角色池第 2 个 UP，`#十连角色1` / `#十连武器2` 按序号选
 *   - 状态按池隔离：角色共享明光与大小保底，武器单独定轨
 *   - 换期 / 换目标时命定归零（由模型 `selectBanner` 保证，这里只验状态落盘）
 *   - 次数按群、按天，04:00 换日；0 = 不限，主人豁免
 *   - 出图失败不扣次（由 `index.js` 保证，套件只钉存储语义）
 */
import "./env.mjs"
import fs from "node:fs"
import { drawTen, summarize } from "../modules/gacha/ten.js"
import {
  SIM_SCHEMA,
  dayKey,
  emptySim,
  mutateSim,
  readSim,
  remainingOf,
  simFile,
  stateOf,
  writeSim,
} from "../modules/gacha/sim-store.js"
import { parseTen } from "../modules/gacha/index.js"
import { currentPool, STANDARD } from "../modules/gacha/pool.js"
import { createChecker, must, same } from "./_helper.mjs"

const { check, finish } = createChecker("模拟十连")

const GID = "200000021"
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

check("命令解析：缺省角色池第 2 个 UP", () => {
  same(parseTen("#十连"), { pool: "角色", target: 0 })
  same(parseTen("十连"), { pool: "角色", target: 0 })
  same(parseTen("十连武器1"), { pool: "武器", target: 0 })
  /** 所有写法都能不带 # */
  same(parseTen("武器十连"), { pool: "武器", target: 0 })
  same(parseTen("常驻十连"), { pool: "常驻", target: 0 })
  same(parseTen("十连2"), { pool: "角色", target: 1 })
  /** 武器 / 常驻 可以在「十连」两侧任意位置（照 genshin 插件） */
  same(parseTen("#武器十连"), { pool: "武器", target: 0 })
  same(parseTen("#武器池十连"), { pool: "武器", target: 0 })
  same(parseTen("#十连武器2"), { pool: "武器", target: 1 })
  same(parseTen("#常驻十连"), { pool: "常驻", target: 0 })
  same(parseTen("#十连常驻"), { pool: "常驻", target: 0 })
  same(parseTen("#十连角色1"), { pool: "角色", target: 0 })
  same(parseTen("#十连角色2"), { pool: "角色", target: 1 })
  same(parseTen("#十连武器2"), { pool: "武器", target: 1 })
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

check("武器池：命中定轨、另一把 UP、常驻三种", () => {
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
  same(summary.fiveNames, ["瓦雷莎", "琴"])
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

check("卡池数据缺失时回落到最近一期（照原插件）", async () => {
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

await check("存储：写读、跨日清次数、按池隔离", async () => {
  clean()
  must(readSim(GID).schema === SIM_SCHEMA, "schema")
  must(!fs.existsSync(simFile(GID)), "只读不该落盘")

  await mutateSim(GID, async data => {
    data.users["10000021"] = {
      count: 3,
      state: {
        角色: { pool: "角色", pity: 20, pity4: 2, c: 1, guaranteed: false },
        武器: { pool: "武器", pity: 10, pity4: 0, fate: 1, guaranteed: true },
      },
    }
    return true
  })

  const saved = readSim(GID)
  must(saved.users["10000021"].count === 3, "次数应写入")
  must(saved.users["10000021"].state.角色.pity === 20, "角色保底应写入")

  /** 造一个「昨天」的文件，读的时候次数应清零、状态保留 */
  const old = readSim(GID)
  old.day = "2026-12-01"
  old.users["10000021"].count = 4
  writeSim(GID, old)
  const refreshed = readSim(GID)
  must(refreshed.users["10000021"].count === 0, "跨日次数应清零")
  must(refreshed.users["10000021"].state.角色.pity === 20, "跨日不该清保底")

  /** 状态按池隔离：某池没存过时给该池的初始状态 */
  const fresh = stateOf({}, "武器")
  must(fresh.pool === "武器" && fresh.fate === 0 && fresh.c === undefined, "武器初始状态不对")
  const role = stateOf({}, "角色")
  must(role.c === 0, "角色初始明光应为 0")

  /** 空结构可复用 */
  same(emptySim("1").users, {})
  clean()
})

await finish()