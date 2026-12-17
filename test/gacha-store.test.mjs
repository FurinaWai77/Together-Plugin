/**
 * 抽卡用户预设（设计文档 §七.4）
 *
 * 只盯四件事：出厂值不落盘、改过才写、坏文件能重建、同一个人并发写不丢更新。
 * 另外钉一下 `pinkData` 的形状 —— 模板取不到字段会渲染成空白，比抛错更难发现。
 */
import "./env.mjs"
import assert from "node:assert/strict"
import fs from "node:fs"
import {
  GACHA_SCHEMA,
  defaultGacha,
  mutateUser,
  readUser,
  userFile,
  writeUser,
} from "../modules/gacha/store.js"
import { pinkData, settingsData } from "../modules/gacha/view.js"
import { saveTable } from "../modules/gacha/income.js"
import { createChecker, must } from "./_helper.mjs"

const { check, finish } = createChecker("抽卡预设")

const QQ = "10000011"

/** 每个用例从干净文件开始 */
const clean = () => fs.rmSync(userFile(QQ), { force: true })

check("没记录过时返回出厂值，且不写盘", () => {
  clean()
  const data = readUser(QQ)
  must(data.schema === GACHA_SCHEMA, "schema 不对")
  assert.deepEqual(data.pink, { 粉球: 0, 原石: 0, 结晶: 0, 星辉: 0, updatedAt: 0 })
  must(data.save.跨度 === 3, "默认跨度应为 3")
  must(data.save.激励.看播.天数 === 5 && data.save.激励.直播.天数 === 5, "激励默认天数不对")
  must(!fs.existsSync(userFile(QQ)), "只读不该落盘")
})

await check("文件写入失败时不把预设当作已保存", async () => {
  clean()
  const tmp = `${userFile(QQ)}.${process.pid}.tmp`
  fs.mkdirSync(tmp, { recursive: true })
  try {
    const result = await mutateUser(QQ, data => {
      data.pink.原石 = 160
      return data.pink
    })
    assert.equal(result, null)
    assert.equal(readUser(QQ).pink.原石, 0)
  } finally {
    fs.rmdirSync(tmp)
  }
})

check("写一次之后能读回来", () => {
  clean()
  const data = readUser(QQ)
  data.pink = { ...data.pink, 粉球: 20, 原石: 15000, updatedAt: 1_800_000_000_000 }
  writeUser(QQ, data)

  const back = readUser(QQ)
  must(back.pink.粉球 === 20 && back.pink.原石 === 15000, "值没写进去")
  must(back.pink.星辉 === 0, "其余字段应保持 0")
  clean()
})

await check("已开启直播的旧档按 5 天估算，查询与修改粉球保留原设置", async () => {
  clean()
  const legacy = defaultGacha()
  legacy.save.激励 = { 看播: { 开: true, 天数: 1 }, 直播: { 开: true, 天数: 1 } }
  assert.ok(writeUser(QQ, legacy))
  const original = fs.readFileSync(userFile(QQ), "utf8")
  const { save } = readUser(QQ)
  const page = settingsData(save, { version: "7.4", days: 42 })
  assert.equal(page.summary.find(item => item.label === "每日开播任务").value, "开启，5 天")
  const table = saveTable({ currentVersion: "7.4", remainingDays: 42, save })
  assert.deepEqual(table.incentives.map(row => [row.label, row.cells[0]]), [
    ["看直播打卡（1 天）", "0.3"],
    ["每日开播任务（5 天）", "5.3"],
  ])
  assert.equal(fs.readFileSync(userFile(QQ), "utf8"), original)
  await mutateUser(QQ, data => { data.pink.粉球 = 10 })
  const stored = JSON.parse(fs.readFileSync(userFile(QQ), "utf8"))
  assert.equal(stored.pink.粉球, 10)
  assert.equal(stored.save.激励.直播.天数, 1)
  clean()
})

check("坏文件与越界值都被修正，而不是抛错", () => {
  clean()
  fs.mkdirSync(userFile(QQ).replace(/[/\\][^/\\]+$/, ""), { recursive: true })
  fs.writeFileSync(userFile(QQ), JSON.stringify({ schema: GACHA_SCHEMA, pink: { 粉球: -5, 原石: "abc" }, save: { 跨度: 9, 激励: { 看播: { 开: 1, 天数: 99 } } } }))

  const data = readUser(QQ)
  must(data.pink.粉球 === 0, "负数应归 0")
  must(data.pink.原石 === 0, "非数字应归 0")
  must(data.save.跨度 === 3, "跨度越界应回默认 3")
  must(data.save.激励.看播.开 === true, "1 应转成 true")
  must(data.save.激励.看播.天数 === 40, "天数应封顶 40")

  fs.writeFileSync(userFile(QQ), "{ 这不是 JSON")
  const rebuilt = readUser(QQ)
  must(rebuilt.pink.粉球 === 0 && rebuilt.save.跨度 === 3, "坏文件应回落到出厂值")
  clean()
})

await check("并发改同一个人：两条命令都不会丢", async () => {
  clean()
  await mutateUser(QQ, async data => {
    data.pink.粉球 = 10
  })
  await Promise.all([
    mutateUser(QQ, async data => {
      data.pink.原石 = 1000
    }),
    mutateUser(QQ, async data => {
      data.pink.星辉 = 15
    }),
  ])

  const back = readUser(QQ)
  must(back.pink.粉球 === 10, "旧值应保留")
  must(back.pink.原石 === 1000 && back.pink.星辉 === 15, "两次并发写应都生效")
  clean()
})

check("粉球图的 view model 字段齐全", () => {
  const data = pinkData({ 粉球: 30, 原石: 12000, 结晶: 0, 星辉: 40, updatedAt: 1_800_000_000_000 })
  must(data.title === "当前可抽次数", `标题不对：${data.title}`)
  must(data.total === 113, `合计应为 113，实际 ${data.total}`)
  must(data.rows.length === 3, "应有三行折算")
  for (const row of data.rows) {
    for (const key of ["label", "detail", "pulls", "note"]) must(key in row, `行里缺 ${key}`)
  }
  /** 余数为 0 时该留空，不显示「剩 0」 */
  must(data.rows[1].note === "" && data.rows[2].note === "", "余数为 0 时不该显示零头")

  /** 有零头时才显示 */
  const withRemainder = pinkData({ 粉球: 0, 原石: 150, 结晶: 10, 星辉: 7, updatedAt: 1_800_000_000_000 })
  must(withRemainder.rows[1].note === "", "150+10 应整除，不该有零头")
  must(withRemainder.rows[2].note === "剩余 2 个", `星辉零头应显示，实际「${withRemainder.rows[2].note}」`)
  must(Boolean(data.updatedAt) && Boolean(data.tip), "更新时间与页脚提示不能为空")
  assert.match(data.tip, /估算，非游戏内保证/)
})

check("出厂值与默认常量一致", () => {
  const base = defaultGacha()
  must(base.save.跨度 === 3, "跨度默认值")
  must(base.save.首充已氪.length === 0, "首充已氪默认应为空")
  must(base.save.激励.看播.开 === false && base.save.激励.直播.开 === false, "激励默认关")
})

await finish()
