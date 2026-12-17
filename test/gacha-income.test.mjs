/**
 * 攒抽计算：三档、首充、激励两轨、纠缠项，以及 `#攒抽设置` 的解析与落地
 *
 * 全部是纯函数（`rules.js` / `income.js` / `settings.js`），不起框架、不读写文件。
 * 口径见设计文档 §五：每档一版、主线/地图/商店/节庆的纠缠直接计入抽数、
 * 首充与激励单独列出（首充不随版本，周年庆重置）。
 */
import "./env.mjs"
import assert from "node:assert/strict"
import { normalizePeriods, parsePoolTime, pickCurrent, remainingDays } from "../modules/gacha/calendar.js"
import { saveData, settingsData } from "../modules/gacha/view.js"
import { FIRST_CHARGE_TOTAL, INCENTIVE, MAX_INCENTIVE_DAYS, VERSIONS, versionAt, festivalsIn } from "../modules/gacha/rules.js"
import {
  firstChargeGems,
  incentiveGems,
  saveTable,
  tierBreakdown,
  tierGems,
  tierPulls,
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

check("按 42 天周期排版本：7.3 起算，7.4 顺延", () => {
  const at = t => versionAt(Date.parse(t))
  const v = at("2026-12-16T12:00:00+08:00")
  must(v.version === "7.3", `2026-12-16 应为 7.3，实际 ${v.version}`)
  must(v.remainingDays === 42, `开池当天应剩 42 天，实际 ${v.remainingDays}`)
  const next = at("2027-01-27T12:00:00+08:00")
  must(next.version === "7.4", `2027-01-27 应为 7.4，实际 ${next.version}`)
})

check("缺少日历时上海时间 04:00 扣一天，换版仍等到 06:00", () => {
  for (const [time, version, days] of [
    ["2026-12-17 03:59:59", "7.3", 42],
    ["2026-12-17 04:00:00", "7.3", 41],
    ["2026-12-17 05:59:59", "7.3", 41],
    ["2026-12-17 06:00:00", "7.3", 41],
    ["2027-01-27 03:59:59", "7.3", 1],
    ["2027-01-27 04:00:00", "7.3", 0],
    ["2027-01-27 05:59:59", "7.3", 0],
    ["2027-01-27 06:00:00", "7.4", 42],
  ]) {
    const current = versionAt(parsePoolTime(time))
    assert.deepEqual([current.version, current.remainingDays], [version, days], time)
  }
})

check("节庆：版本窗口内落到春节/周年庆才计", () => {
  const seven3 = festivalsIn(VERSIONS["7.3"])
  const seven4 = festivalsIn(VERSIONS["7.4"])
  must(seven3.length === 0, `7.3 窗口内不应有节庆，实际 ${JSON.stringify(seven3)}`)
  must(seven4.some(item => item.label === "海灯节"), `7.4 应包含海灯节，实际 ${JSON.stringify(seven4)}`)
  const lantern = seven4.find(item => item.label === "海灯节")
  must(lantern.gems === 1600 && lantern.pulls === 10, `海灯节应为 1600 原石 + 10 纠缠，实际 ${JSON.stringify(lantern)}`)
})

check("首充全档合计 13,080，按已买扣减", () => {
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
  must(incentiveGems("直播", 0) === 0, "0 天没有直播奖励")
  must(incentiveGems("直播", 1) === 250, "1 天应 200 + 50 = 250")
  must(incentiveGems("直播", 20) === 2850, "直播 20 天应 50 + 2800 = 2850")
  must(incentiveGems("直播", 99) === 4850, "超过上限按满档 4850")
  assert.deepEqual(INCENTIVE.看播.map(i => i.days), [1, 5, 10, 20, 30, 40])
  assert.deepEqual(INCENTIVE.直播.map(i => i.days), [1, 1, 5, 10, 20, 30, 40])
  must(MAX_INCENTIVE_DAYS === 40, "上限应为 40")
})

check("原石折算：整抽取整、激励保留一位小数", () => {
  must(toPulls(11570) === 72, "11570 应折 72 抽")
  must(toPullsText(100) === "0.6", "100 应显示 0.6")
  must(toPullsText(2800) === "17.5", "2800 应显示 17.5")
  must(toPullsText(3840) === "24", "整数不带小数点")
})

check("一版三档的原石：月卡与纪行只加在对应档", () => {
  const v = VERSIONS["7.3"]
  const zero = tierGems(v, 42, tierOf("zero"))
  const month = tierGems(v, 42, tierOf("month"))
  const both = tierGems(v, 42, tierOf("both"))
  must(zero === 10620, `零氪应为 10620，实际 ${zero}`)
  must(month === zero + 90 * 42, "小月卡应加 90×42")
  must(both === month + 680, "大小月卡再加纪行 680 原石")
  must(tierGems(v, 999, tierOf("zero")) === zero, "超过版本天数应截断")
})

check("纠缠项：主线、地图、商店、节庆直接加抽", () => {
  must(tierPulls(VERSIONS["7.2"]) === 2 + 25 + 10, `7.2 纠缠应为 37，实际 ${tierPulls(VERSIONS["7.2"])}`)
  must(tierPulls(VERSIONS["7.3"]) === 2 + 10, `7.3 纠缠应为 12，实际 ${tierPulls(VERSIONS["7.3"])}`)
  const seven4 = tierPulls(VERSIONS["7.4"])
  must(seven4 === 0 + 25 + 10 + 10, `7.4 纠缠应为 45（含海灯节），实际 ${seven4}`)
})

check("版本表：当前版本按剩余天数，后续版本按整版", () => {
  const table = saveTable({ currentVersion: "7.2", remainingDays: 26, save: base })
  assert.deepEqual(table.columns.map(c => c.name), ["7.2", "7.3", "7.4"])
  assert.deepEqual(table.columns.map(c => c.days), [26, 42, 42])
  must(table.columns[0].isCurrent === true && table.columns[1].isCurrent === false, "当前列标记不对")

  const zero = table.rows.find(r => r.key === "zero").cells
  const month = table.rows.find(r => r.key === "month").cells
  const both = table.rows.find(r => r.key === "both").cells
  must(zero[0] === 97, `当前版本零氪应为 97，实际 ${zero[0]}`)
  must(zero[1] === 78, `7.3 整版零氪应为 78，实际 ${zero[1]}`)
  must(zero[2] === 118, `7.4 零氪应为 118，实际 ${zero[2]}`)
  must(month[0] === 112 && month[1] === 102 && month[2] === 141, `小月卡列不对：${month}`)
  must(both[0] === 120 && both[1] === 110 && both[2] === 150, `大小月卡列不对：${both}`)
})

check("首充不占档位，单独一项且不随版本变化", () => {
  const table = saveTable({ currentVersion: "7.2", remainingDays: 26, save: base })
  must(table.firstCharge.gems === 13080, `未买时应为 13080，实际 ${table.firstCharge.gems}`)
  must(table.firstCharge.pulls === "81.8", `折算应为 81.8，实际 ${table.firstCharge.pulls}`)

  const consumed = saveTable({ currentVersion: "7.2", remainingDays: 26, save: { ...base, 首充已氪: [6480] } })
  must(consumed.firstCharge.gems === 6600, `扣 6480 后应为 6600，实际 ${consumed.firstCharge.gems}`)
  must(consumed.firstCharge.pulls === "41.3", `折算应为 41.3，实际 ${consumed.firstCharge.pulls}`)

  const narrow = saveTable({ currentVersion: "7.2", remainingDays: 26, save: { ...base, 跨度: 1 } })
  assert.deepEqual(narrow.columns.map(c => c.name), ["7.2"])
})

check("余三天只缩短按天项，固定奖励的假设标在图上", () => {
  const table = saveTable({ currentVersion: "7.2", remainingDays: 3, save: base })
  assert.deepEqual(table.rows.map(r => r.cells[0]), [88, 90, 98])
  must(saveData(table, "7.2").tip.includes("整版未领"), "标明活动等固定奖励的口径")
})

check("剩余零天不再计任何收益，设置页也不显示整版", () => {
  const save = applySettings(base, { 激励: { track: "看播", 开: true, 天数: 5 } })
  const table = saveTable({ currentVersion: "7.2", remainingDays: 0, save })
  assert.deepEqual(table.rows.map(r => r.cells[0]), [0, 0, 0])
  assert.deepEqual(table.incentives[0].cells, ["0", "0.6", "0.6"])
  const page = settingsData(save, { version: "7.2", days: 0 })
  must(page.detailTitle.includes("剩余 0 天"), "剩余 0 天不能被换成整版")
  assert.deepEqual(page.items, [])
})

check("当前版本未收录时只用最新一版整版估算，并提示回退", () => {
  const table = saveTable({ currentVersion: "9.9", remainingDays: 3, save: base })
  assert.deepEqual(table.columns.map(c => [c.name, c.days]), [["7.4", 42]])
  assert.deepEqual(table.rows.map(r => r.cells[0]), [118, 141, 150])
  const page = saveData(table, "7.4", true)
  must(page.subtitle.includes("整版估算"), "须说明所用数据")
  must(!page.columns[0].label.includes("还剩"), "回退值不能冒充实际剩余天数")
  const settings = settingsData(base, { version: "7.4", days: 42, fallback: true })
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
  assert.deepEqual(table.incentives[0].cells, ["0.6", "0.6", "0.6"])
  assert.deepEqual(table.incentives[1].cells, ["17.8", "17.8", "17.8"])
})

check("明细拆项：原石项与纠缠项都在", () => {
  const items = tierBreakdown(VERSIONS["7.3"], 26, tierOf("both"))
  const labels = items.map(i => i.label)
  for (const label of [
    "每日委托",
    "小月卡",
    "版本活动",
    "深境螺旋",
    "幻想真境剧诗",
    "幽境危战",
    "版本更新补偿",
    "前瞻兑换码",
    "大月卡（纪行）",
    "主线任务",
    "商店兑换",
  ]) {
    must(labels.includes(label), `明细里缺 ${label}`)
  }
  const month = items.find(i => i.label === "小月卡")
  must(month.gems === 90 * 26, "月卡应按天数算")
  must(items.find(i => i.label === "主线任务").pulls === 2, "主线应给 2 纠缠")
  must(items.find(i => i.label === "大月卡（纪行）").gems === 680, "纪行原石应为 680")
  must(items.find(i => i.label === "大月卡（纪行）").pulls === 4, "纪行应给 4 纠缠")
})

check("设置明细计入全部纠缠，商店按期数说明", () => {
  const page = settingsData(base, { version: "7.4", days: 42 })
  for (const [label, pulls] of [
    ["地图探索", "25"],
    ["商店兑换", "10"],
    ["大月卡（纪行）", "8"],
    ["海灯节", "20"],
  ]) {
    const row = page.items.find(item => item.label === label)
    assert.equal(row.pulls, pulls, label)
    assert.match(row.detail, /纠缠/)
    assert.doesNotMatch(row.detail, /= .*原石/)
  }
  assert.match(page.tip, /商店每期 5 抽，共 2 期/)
  const previous = settingsData(base, { version: "7.3", days: 42 })
  assert.equal(previous.items.find(item => item.label === "主线任务").pulls, "5")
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
  const parse = msg => parseSettingsMessage(msg)
  for (const msg of [
    "#攒抽设置 首充 已买",
    "#攒抽设置 首充 已买 100",
    "#攒抽设置 激励 开 看播 41",
    "#攒抽设置 激励 开 看播 -1",
    "#攒抽设置 激励 开 直播 1e1",
    "#攒抽设置 跨度 4",
    "#攒抽设置 跨度",
    "#攒抽设置 重置 1",
  ]) {
    must(parse(msg).kind === SETTING_KIND.invalid, `「${msg}」应为 invalid`)
  }
})

check("直播开启最低 5 天", () => {
  assert.equal(applySettings(base, { 激励: { track: "直播", 开: true } }).激励.直播.天数, 5)
  assert.equal(applySettings(base, { 激励: { track: "直播", 开: true, 天数: 2 } }).激励.直播.天数, 5)
  assert.equal(applySettings(base, { 激励: { track: "直播", 开: true, 天数: 20 } }).激励.直播.天数, 20)
  /** 看播不受这条约束 */
  assert.equal(applySettings(base, { 激励: { track: "看播", 开: true, 天数: 1 } }).激励.看播.天数, 1)
})

check("设置落地：累加已买、开关互不影响、重置回出厂", () => {
  const first = applySettings(base, { 首充: { 已氪: [6480] } })
  must(first.首充已氪.join(",") === "6480", "首充应写入")

  const more = applySettings(first, { 首充: { 已氪: [3280] } })
  must(more.首充已氪.join(",") === "3280,6480", `并列多档应合并排序，实际 ${more.首充已氪}`)

  const opened = applySettings(base, { 激励: { track: "看播", 开: true, 天数: 10 } })
  must(opened.激励.看播.开 === true && opened.激励.看播.天数 === 10, "看播应开")
  must(opened.激励.直播.开 === false, "直播不受影响")

  const reset = applySettings(more, { reset: true })
  assert.deepEqual(reset.首充已氪, [])
  must(reset.跨度 === base.跨度, "重置应回默认跨度")
})

await finish()
