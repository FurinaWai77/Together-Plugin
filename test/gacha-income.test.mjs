/**
 * 攒抽计算：四档、首充、激励两轨，以及 `#攒抽设置` 的解析与落地
 *
 * 全部是纯函数（`rules.js` / `income.js` / `settings.js`），不起框架、不读写文件。
 * 抓的是设计文档 §五 / §六 里最容易做错的几条：
 *   - 只有当前版本按剩余天数算，后续版本按整版
 *   - 首充一次性收益只落当前版本列
 *   - 激励累加「累计天数 ≤ 设定天数」的奖励
 *   - 星尘按抽数直接加，不折原石
 *   - 设置项非法一律 invalid（调用方静默）
 */
import "./env.mjs"
import assert from "node:assert/strict"
import { normalizePeriods, parsePoolTime, pickCurrent, remainingDays } from "../modules/gacha/calendar.js"
import { saveData, settingsData } from "../modules/gacha/view.js"
import {
  FIRST_CHARGE_TOTAL,
  INCENTIVE,
  MAX_INCENTIVE_DAYS,
  VERSIONS,
} from "../modules/gacha/rules.js"
import {
  firstChargeGems,
  incentiveGems,
  saveTable,
  tierBreakdown,
  tierGems,
  toPulls,
  toPullsText,
  TIERS,
} from "../modules/gacha/income.js"
import { parseSettingsMessage, applySettings, SETTING_KIND } from "../modules/gacha/settings.js"
import { defaultGacha } from "../modules/gacha/store.js"
import { createChecker, must } from "./_helper.mjs"

const { check, finish } = createChecker("攒抽计算")

const tierOf = key => TIERS.find(item => item.key === key)
const base = defaultGacha().save

check("攒抽按整个版本算到下半结束，上海时间凌晨四点换日", () => {
  const periods = normalizePeriods([
    { version: "7.2", half: "下半", from: "2026-11-24 18:00:00", to: "2026-12-15 14:59:59" },
    { version: "7.2", half: "上半", from: "2026-11-04 06:00:00", to: "2026-11-24 17:59:59" },
  ])
  for (const [time, days] of [
    ["2026-11-04 06:00:00", 42],
    ["2026-11-24 17:59:59", 22],
    ["2026-11-24 18:00:00", 22],
    ["2026-12-13 03:59:59", 4],
    ["2026-12-13 04:00:00", 3],
    ["2026-12-15 14:59:59", 1],
  ]) {
    const now = parsePoolTime(time)
    assert.equal(remainingDays(pickCurrent(periods, now), now), days, time)
  }
  assert.equal(pickCurrent(periods, parsePoolTime("2026-11-04 05:59:59")), null)
  assert.equal(pickCurrent(periods, parsePoolTime("2026-12-15 15:00:00")), null)
})

check("首充全档合计 13,080，按已氪扣减", () => {
  must(FIRST_CHARGE_TOTAL === 13080, `全档应为 13,080，实际 ${FIRST_CHARGE_TOTAL}`)
  must(firstChargeGems([]) === 13080, "未扣应为全档")
  must(firstChargeGems([6480]) === 6600, `扣 6480 后应为 6600，实际 ${firstChargeGems([6480])}`)
  must(firstChargeGems([60, 300]) === 12720, "扣多档应累加")
  must(firstChargeGems([60, 300, 980, 1980, 3280, 6480]) === 0, "全扣完应为 0")
})

check("激励：每档是一张独立奖励卡，按累计天数相加", () => {
  must(incentiveGems("看播", 0) === 0, "0 天应为 0")
  must(incentiveGems("看播", 1) === 50, "1 天应 50")
  must(incentiveGems("看播", 5) === 100, "5 天应 50 + 50 = 100")
  must(incentiveGems("看播", 10) === 200, "10 天应再加 100")
  must(incentiveGems("看播", 40) === 700, "40 天应合计 700")
  must(incentiveGems("直播", 20) === 2800, "直播 20 天应 2800")
  must(incentiveGems("直播", 99) === 4800, "超过上限按满档 4800")
  assert.deepEqual(INCENTIVE.看播.map(i => i.days), [1, 5, 10, 20, 30, 40])
  must(MAX_INCENTIVE_DAYS === 40, "上限应为 40")
})

check("原石折算：四档取整、激励保留一位小数", () => {
  must(toPulls(11570) === 72, "11570 应折 72 抽")
  must(toPullsText(100) === "0.6", "100 应显示 0.6")
  must(toPullsText(2800) === "17.5", "2800 应显示 17.5")
  must(toPullsText(3840) === "24", "整数不带小数点")
})

check("一档一版的原石：月卡与纪行只加在对应档", () => {
  const v = VERSIONS["7.3"]
  const zero = tierGems(v, 42, tierOf("zero"))
  const month = tierGems(v, 42, tierOf("month"))
  const both = tierGems(v, 42, tierOf("both"))
  must(zero === 11570, `零氪应为 11570，实际 ${zero}`)
  must(month === zero + 90 * 42, "小月卡应加 90×42")
  must(both === month + 120, "大小月卡再加纪行 120")
  /** 剩余天数不能超过版本天数 */
  must(tierGems(v, 999, tierOf("zero")) === zero, "超过版本天数应截断")
})

check("版本表：当前版本按剩余天数，后续版本按整版", () => {
  const table = saveTable({ currentVersion: "7.2", remainingDays: 26, save: base })
  assert.deepEqual(table.columns.map(c => c.name), ["7.2", "7.3"])
  assert.deepEqual(table.columns.map(c => c.days), [26, 42])
  must(table.columns[0].isCurrent === true && table.columns[1].isCurrent === false, "当前列标记不对")

  const zero = table.rows.find(r => r.key === "zero").cells
  const month = table.rows.find(r => r.key === "month").cells
  const both = table.rows.find(r => r.key === "both").cells
  const first = table.rows.find(r => r.key === "first").cells

  /** 26 天：60×26 + 3600 + 2400 + 800 + 1350 + 600 + 300 = 10610 → 66 抽 + 星尘 5 */
  must(zero[0] === 71, `当前版本零氪应为 71，实际 ${zero[0]}`)
  /** 整版：11570 → 72 抽 + 5 */
  must(zero[1] === 77, `整版零氪应为 77，实际 ${zero[1]}`)
  must(month[0] === 85 && month[1] === 100, "小月卡列不对")
  must(both[0] === 86 && both[1] === 101, "大小月卡列不对")
  /** 首充只落当前版本 */
  must(first[0] === 168, `首充当前版本应为 168，实际 ${first[0]}`)
  must(first[1] === both[1], "后续版本的首充档应与大小月卡相同")
})

check("首充扣减与跨度设置生效", () => {
  const consumed = { ...base, 首充已氪: [6480] }
  const table = saveTable({ currentVersion: "7.2", remainingDays: 26, save: consumed })
  const first = table.rows.find(r => r.key === "first").cells
  /** 10610 + 月卡 90×26 + 纪行 120 + 首充 6600 = 19670 → 122 抽 + 星尘 5 */
  must(first[0] === 127, `扣 6480 后应为 127，实际 ${first[0]}`)

  const narrow = saveTable({ currentVersion: "7.2", remainingDays: 26, save: { ...base, 跨度: 1 } })
  assert.deepEqual(narrow.columns.map(c => c.name), ["7.2"])
})

check("余三天只缩短按天项，首充只落当期，固定奖励的假设标在图上", () => {
  const table = saveTable({ currentVersion: "7.2", remainingDays: 3, save: base })
  assert.deepEqual(table.rows.map(r => r.cells), [[62, 77], [64, 100], [65, 101], [146, 101]])
  must(saveData(table, "7.2").tip.includes("整版未领"), "标明活动等固定奖励的口径")
  const consumed = applySettings(base, { 首充: { 已氪: [6480] } })
  const after = saveTable({ currentVersion: "7.2", remainingDays: 3, save: consumed })
  assert.deepEqual(after.rows.at(-1).cells, [106, 101])
})

check("剩余零天不再计固定奖励、兑换、首充和激励，设置页也不显示整版", () => {
  const save = applySettings(base, { 激励: { track: "看播", 开: true, 天数: 5 } })
  const table = saveTable({ currentVersion: "7.2", remainingDays: 0, save })
  assert.deepEqual(table.rows.map(r => r.cells[0]), [0, 0, 0, 0])
  assert.deepEqual(table.incentives[0].cells, ["0", "0.6"])
  const page = settingsData(save, { version: "7.2", days: 0 })
  must(page.detailTitle.includes("剩余 0 天"), "剩余 0 天不能被换成整版")
  assert.deepEqual(page.items, [])
})

check("当前版本未收录时只用最新一版整版估算，并提示回退", () => {
  const table = saveTable({ currentVersion: "7.4", remainingDays: 3, save: base })
  assert.deepEqual(table.columns.map(c => [c.name, c.days]), [["7.3", 42]])
  assert.deepEqual(table.rows.map(r => r.cells[0]), [77, 100, 101, 183])
  const page = saveData(table, "7.3", true)
  must(page.subtitle.includes("整版估算"), "须说明所用数据")
  must(!page.columns[0].label.includes("还剩"), "回退值不能冒充实际剩余天数")
  const settings = settingsData(base, { version: "7.3", days: 42, fallback: true })
  must(settings.detailTitle.includes("整版估算"), "明细也要提示回退")
})

check("激励两轨只在开启时出现，且与版本列对齐", () => {
  const off = saveTable({ currentVersion: "7.2", remainingDays: 26, save: base })
  must(off.incentives.length === 0, "默认关不应有激励行")

  const on = {
    ...base,
    激励: { 看播: { 开: true, 天数: 5 }, 直播: { 开: true, 天数: 20 } },
  }
  const table = saveTable({ currentVersion: "7.2", remainingDays: 26, save: on })
  must(table.incentives.length === 2, "开启后应有两行")
  assert.deepEqual(table.incentives[0].cells, ["0.6", "0.6"])
  assert.deepEqual(table.incentives[1].cells, ["17.5", "17.5"])
})

check("明细拆项：大小月卡含月卡与纪行", () => {
  const items = tierBreakdown(VERSIONS["7.3"], 26, tierOf("both"))
  const labels = items.map(i => i.label)
  for (const label of ["每日委托", "小月卡", "活动", "深境螺旋", "幻想真境剧诗", "幽境危战", "版本补偿", "前瞻直播", "大月卡（纪行）"]) {
    must(labels.includes(label), `明细里缺 ${label}`)
  }
  const month = items.find(i => i.label === "小月卡")
  must(month.gems === 90 * 26, "月卡应按天数算")
})

check("设置解析：首充、激励、跨度、重置", () => {
  const parse = msg => parseSettingsMessage(msg)
  must(parse("#攒抽设置").kind === SETTING_KIND.show, "无参数应为 show")
  must(parse("#攒抽设置 首充 重置").patch.首充.reset === true, "首充重置")
  assert.deepEqual(parse("#攒抽设置 首充 已买 6480 3280").patch.首充.已氪, [6480, 3280])
  assert.deepEqual(parse("#攒抽设置 首充 已氪 6480").patch.首充.已氪, [6480])
  assert.deepEqual(parse("#攒抽设置 激励 开 看播 5").patch.激励, { track: "看播", 开: true, 天数: 5 })
  assert.deepEqual(parse("#攒抽设置 激励 关 直播").patch.激励, { track: "直播", 开: false })
  must(parse("#攒抽设置 跨度 2").patch.跨度 === 2, "跨度")
  must(parse("#攒抽设置 重置").patch.reset === true, "全部重置")
})

check("设置解析：非法输入一律 invalid", () => {
  const bad = [
    "#攒抽设置 首充 已氪 100",
    "#攒抽设置 首充 已氪",
    "#攒抽设置 激励 开 看播 41",
    "#攒抽设置 激励 开 看播 -1",
    "#攒抽设置 激励 开 弹幕 5",
    "#攒抽设置 跨度 4",
    "#攒抽设置 跨度 0x2",
    "#攒抽设置 激励 开 看播 1e1",
    "#攒抽设置 首充 已买 6e1",
    "#攒抽设置 跨度",
    "#攒抽设置 未知 1",
  ]
  for (const msg of bad) {
    must(parseSettingsMessage(msg).kind === SETTING_KIND.invalid, `「${msg}」应判非法`)
  }
})

check("设置落地：累加已氪、开关互不影响、重置回出厂", () => {
  const once = applySettings(base, { 首充: { 已氪: [6480] } })
  assert.deepEqual(once.首充已氪, [6480])
  const twice = applySettings(once, { 首充: { 已氪: [3280] } })
  assert.deepEqual(twice.首充已氪, [3280, 6480].sort((a, b) => a - b))

  const opened = applySettings(base, { 激励: { track: "看播", 开: true, 天数: 10 } })
  must(opened.激励.看播.开 === true && opened.激励.看播.天数 === 10, "看播应开")
  must(opened.激励.直播.开 === false, "直播不受影响")

  const reset = applySettings(twice, { reset: true })
  assert.deepEqual(reset.首充已氪, [])
  must(reset.跨度 === base.跨度, "重置应回默认跨度")
})

await finish()