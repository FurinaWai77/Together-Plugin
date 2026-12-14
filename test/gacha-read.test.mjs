import "./env.mjs"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { mock } from "node:test"
import { createChecker, installFrameworkStubs, makeEvent } from "./_helper.mjs"
import { dayKey, readTenState, simFile, writeTenState } from "../modules/gacha/sim-store.js"
import { defaultGacha, readUser, userFile, writeUser } from "../modules/gacha/store.js"

const { check, finish } = createChecker("抽卡读档保护")
const sent = installFrameworkStubs()
const { CompassGacha } = await import("../apps/gacha.js")
const qq = "10000041"
const other = "10000042"
const used = { day: dayKey(), count: 1, state: {
  角色: { pool: "角色", pity: 72, pity4: 3, guaranteed: true, guaranteed4: true, c: 2 },
  常驻: { pool: "常驻", pity: 49, pity4: 2 },
} }

async function send(msg, groupId, userId = qq) {
  sent.length = 0
  const app = new CompassGacha()
  app.e = makeEvent({ msg, groupId, userId })
  app.e.runtime = { render: async () => Buffer.from("image") }
  const rule = app.rule.find(r => new RegExp(r.reg).test(msg))
  assert.ok(rule, msg)
  await app[rule.fnc]()
  return sent.slice()
}

// 只让指定文件的一次系统调用失败。下一步写入仍能成功，才能发现空档覆盖。
async function failOnce(method, file, nth, run) {
  const original = fs[method]
  let calls = 0
  const stub = mock.method(fs, method, (target, ...args) => {
    if (target === file && ++calls === nth) throw Object.assign(new Error("busy"), { code: "EBUSY" })
    return original(target, ...args)
  })
  try {
    const result = await run()
    assert.ok(calls >= nth, "未触发预期的文件错误")
    return result
  } finally {
    stub.mock.restore()
  }
}

await check("十连首读失败不发图，不重置次数或另一池的保底，恢复后仍受限", async () => {
  const group = "200000041"
  assert.ok(await writeTenState(group, qq, used))
  const file = simFile(group)
  const before = fs.readFileSync(file)
  const run = () => send("#常驻十连", group)
  const replies = await failOnce("readFileSync", file, 1, run)
  assert.equal(replies.length, 1)
  assert.match(replies[0], /稍后再试/)
  assert.deepEqual(fs.readFileSync(file), before)
  assert.deepEqual(await readTenState(group, qq), used)
  assert.match((await run())[0], /今天没球/)
})

await check("发图后合并群档读失败保留他人原档，只暂停本群本人", async () => {
  const group = "200000042"
  assert.ok(await writeTenState(group, other, used))
  const file = simFile(group)
  const before = fs.readFileSync(file)
  const run = () => send("#常驻十连", group)
  const replies = await failOnce("readFileSync", file, 2, run)
  assert.equal(replies.length, 1)
  assert.equal(replies[0][0].type, "image")
  assert.deepEqual(fs.readFileSync(file), before)
  assert.match((await run())[0], /暂停/)
  assert.match((await send("#常驻十连", group, other))[0], /今天没球/)
  assert.deepEqual(await readTenState(group, other), used)
})

for (const msg of ["#粉球21", "#清空粉球", "#攒抽设置 跨度 2", "#我的粉球", "#攒抽", "#攒抽设置"]) {
  await check(`${msg} 读失败不回显空记录、不报成功，恢复后保留其余字段`, async () => {
    const data = defaultGacha()
    Object.assign(data.pink, { 粉球: 20, 原石: 16000, 星辉: 40 })
    data.save.激励.看播.开 = true
    assert.ok(writeUser(qq, data))
    const file = userFile(qq)
    const before = fs.readFileSync(file)
    const run = () => send(msg, "200000043")
    const replies = await failOnce("readFileSync", file, 1, run)
    assert.deepEqual(fs.readFileSync(file), before)
    assert.ok(replies.length <= 1)
    if (replies.length) assert.match(replies[0], /稍后再试/)
    assert.equal((await run()).length, 1)
    const current = readUser(qq)
    assert.equal(current.pink.原石, 16000)
    assert.equal(current.pink.星辉, 40)
    assert.equal(current.save.激励.看播.开, true)
    assert.equal(current.pink.粉球, msg === "#粉球21" ? 21 : msg === "#清空粉球" ? 0 : 20)
    assert.equal(current.save.跨度, msg === "#攒抽设置 跨度 2" ? 2 : 3)
  })
}

await check("损坏的预设无法改名留存时不覆盖原件", async () => {
  const file = userFile(qq)
  fs.writeFileSync(file, '{"schema":1,')
  const before = fs.readFileSync(file)
  await failOnce("renameSync", file, 1, () => send("#粉球21", "200000044"))
  assert.deepEqual(fs.readFileSync(file), before)
})

await check("群档 users 为数组时先保留坏档，不把 QQ 当作数组下标", async () => {
  const group = "200000045"
  const file = simFile(group)
  const broken = JSON.stringify({ schema: 1, group, users: [] })
  fs.writeFileSync(file, broken)
  assert.ok(await writeTenState(group, "42", used))
  const backup = fs.readdirSync(path.dirname(file)).find(name => name.startsWith(group + ".json.broken-"))
  assert.ok(backup)
  assert.equal(fs.readFileSync(path.join(path.dirname(file), backup), "utf8"), broken)
  assert.equal(Array.isArray(JSON.parse(fs.readFileSync(file, "utf8")).users), false)
  assert.deepEqual(await readTenState(group, "42"), used)
})

await finish()
