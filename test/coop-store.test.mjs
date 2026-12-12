/**
 * 联机数据存取（设计文档 §5.5 / §14 的 `coop-store`）
 *
 * 重点是三件事：原子写、坏文件重建、群级锁。
 * 群级锁那条最容易写错 —— 超时**不能**把锁提前放掉，否则「抢到锁的那个任务」
 * 还在跑，后一个任务就进来了，等于没锁。
 *
 * 注意：本套件里的异步用例必须 `await`，否则会和后面用例的 `clean()` 抢文件。
 */
import fs from "node:fs"
import path from "node:path"
import "./env.mjs"
import { env } from "./env.mjs"
import { LIMITS } from "../components/constants.js"
import { withLock } from "../components/json-file.js"
import {
  COOP_SCHEMA,
  coopDir,
  coopFile,
  emptyCoop,
  listGroups,
  mutateCoop,
  readCoop,
  writeCoop,
} from "../modules/coop/store.js"
import { createChecker, must, same } from "./_helper.mjs"

const { check, finish } = createChecker("联机存取")

const GID = "100000001"
const GID2 = "100000002"

/** 每个用例都从干净的文件开始 */
function clean() {
  fs.rmSync(coopDir(), { recursive: true, force: true })
  fs.mkdirSync(coopDir(), { recursive: true })
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

check("空群：读出来是空结构，不落盘", () => {
  clean()
  const data = readCoop(GID)
  same(data.schema, COOP_SCHEMA)
  same(data.group, GID)
  same(data.nextId, 1)
  same(data.teams.length, 0)
  same(data.recent.length, 0)
  must(!fs.existsSync(coopFile(GID)), "只是读一下不该建文件")
})

check("写进去再读回来：内容一致", () => {
  clean()
  const data = emptyCoop(GID)
  data.nextId = 3
  data.teams.push({ id: 1, goal: "周本", members: [{ qq: "200000002" }] })
  must(writeCoop(GID, data) === true, "写入应成功")

  const back = readCoop(GID)
  same(back.nextId, 3)
  same(back.teams.length, 1)
  same(back.teams[0].goal, "周本")
})

check("原子写：不留下 .tmp 残file", () => {
  clean()
  writeCoop(GID, emptyCoop(GID))
  const files = fs.readdirSync(coopDir())
  must(files.length === 1, `目录里应只有 1 个文件，实际 ${files.join(", ")}`)
  must(files[0].endsWith(".json"), `应只有 .json，实际 ${files[0]}`)
})

check("坏文件：改名成 .broken-<ts> 并重建空结构", () => {
  clean()
  fs.writeFileSync(coopFile(GID), "{ 这不是 json", "utf8")
  const data = readCoop(GID)
  same(data.teams.length, 0, "应重建为空结构")

  const files = fs.readdirSync(coopDir())
  const broken = files.filter(f => f.includes(".broken-"))
  must(broken.length === 1, `应留下 1 个坏文件备份，实际 ${files.join(", ")}`)
})

check("形状不对（缺 teams）也当坏文件处理", () => {
  clean()
  fs.writeFileSync(coopFile(GID), JSON.stringify({ schema: 1, group: GID }), "utf8")
  const data = readCoop(GID)
  must(Array.isArray(data.teams), "teams 应被补齐成数组")
  must(fs.readdirSync(coopDir()).some(f => f.includes(".broken-")), "应留下坏文件备份")
})

await check("mutateCoop：action 返回的 result 会带出来，数据也会落盘", async () => {
  clean()
  const r = await mutateCoop(GID, data => {
    data.nextId = 9
    return { data, result: { ok: true, changed: true, echo: "hi" } }
  })
  must(r.ok === true, `应成功，实际 ${JSON.stringify(r)}`)
  same(r.value.result.echo, "hi")
  same(readCoop(GID).nextId, 9, "changed=true 时应落盘")
})

await check("mutateCoop：result.changed=false 时不落盘", async () => {
  clean()
  const r = await mutateCoop(GID, data => {
    data.nextId = 9
    return { data, result: { ok: true, changed: false } }
  })
  must(r.ok === true, "锁应正常拿到")
  must(!fs.existsSync(coopFile(GID)), "没变化就不该建文件")
})

await check("mutateCoop：同一群的两个写操作串行，不会互相覆盖", async () => {
  clean()
  /** 每个任务都「读-改-写」，sleep 制造交错机会；串行时两个 push 都会留下 */
  const task = label =>
    mutateCoop(GID, async data => {
      await sleep(30)
      data.teams.push({ id: data.teams.length + 1, goal: label })
      return { data, result: { ok: true, changed: true } }
    })

  const results = await Promise.all([task("A"), task("B")])
  must(results.every(r => r.ok), `两个都应成功：${JSON.stringify(results.map(r => r.ok))}`)
  const teams = readCoop(GID).teams
  same(teams.length, 2, `两条都该留下，实际 ${teams.length}`)
})

await check("mutateCoop：不同群互不阻塞", async () => {
  clean()
  const [a, b] = await Promise.all([
    mutateCoop(GID, async data => {
      await sleep(200)
      return { data, result: { ok: true, changed: false } }
    }),
    mutateCoop(GID2, async data => {
      await sleep(10)
      return { data, result: { ok: true, changed: false } }
    }),
  ])
  must(a.ok && b.ok, "两个群都应成功")
})

await check("mutateCoop：超时返回 lock-timeout，且第二个任务体不执行", async () => {
  clean()
  let secondRan = false
  /** 先占住锁 300ms，第二个任务只等 50ms */
  const holder = mutateCoop(GID, async data => {
    await sleep(300)
    data.nextId = 42
    return { data, result: { ok: true, changed: true } }
  })

  await sleep(20)
  const timedOut = await mutateCoop(
    GID,
    async data => {
      secondRan = true
      return { data, result: { ok: true, changed: true } }
    },
    { waitMs: 50 },
  )
  must(timedOut.ok === false, "应超时")
  same(timedOut.reason, "lock-timeout")
  must(secondRan === false, "超时的任务体不该被执行")

  await holder
  same(readCoop(GID).nextId, 42, "先拿到锁的那个任务要正常完成")
})

await check("mutateCoop：action 抛错时返回 task-failed 并把错误带出来，锁不会卡死", async () => {
  clean()
  const bad = await mutateCoop(GID, () => {
    throw new Error("故意炸一下")
  })
  must(bad.ok === false, "应失败")
  same(bad.reason, "task-failed")
  must(bad.error instanceof Error, "应把原始错误带出来")

  /** 锁没卡死：下一次写还能拿到 */
  const good = await mutateCoop(GID, data => {
    data.nextId = 7
    return { data, result: { ok: true, changed: true } }
  })
  must(good.ok === true, "锁不该卡死，后续写应成功")
  same(readCoop(GID).nextId, 7)
})

await check("withLock：同一个 key 排队顺序与调用顺序一致", async () => {
  const order = []
  const task = label =>
    withLock("order-test", async () => {
      order.push(label)
      await sleep(10)
      return label
    })
  const results = await Promise.all([task("A"), task("B"), task("C")])
  same(order.join(""), "ABC")
  same(results.map(r => r.value).join(""), "ABC")
})

await check("listGroups：只认纯数字文件名", async () => {
  clean()
  writeCoop(GID, emptyCoop(GID))
  writeCoop(GID2, emptyCoop(GID2))
  fs.writeFileSync(path.join(coopDir(), "notes.json"), "{}", "utf8")
  fs.writeFileSync(path.join(coopDir(), "123.tmp"), "{}", "utf8")

  const groups = await listGroups()
  same(groups.length, 2, `应只认出 2 个群，实际 ${groups.join(", ")}`)
  must(groups.includes(GID) && groups.includes(GID2), `群号应齐全，实际 ${groups.join(", ")}`)
})

await check("listGroups：目录不存在时返回空数组，不抛错", async () => {
  fs.rmSync(coopDir(), { recursive: true, force: true })
  const groups = await listGroups()
  same(groups.length, 0)
})

check("数据目录跟着 COMPASS_DATA_DIR 走（套件不污染真实 data/）", () => {
  must(
    path.resolve(coopDir()).startsWith(path.resolve(env.dataDir)),
    `coopDir 应在临时目录下：${coopDir()} vs ${env.dataDir}`,
  )
  same(LIMITS.lockWaitMs, 10000, "锁等待默认值应与设计文档一致")
})

await finish()
