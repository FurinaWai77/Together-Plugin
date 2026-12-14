/**
 * 粉球计算器：解析与折算
 *
 * 只测纯函数（`modules/gacha/parse.js`），不起框架、不碰文件。
 * 抓的是设计文档 §二 / §四 里最容易做错的几条：
 *   - 键值连写与空格分隔两种写法等价
 *   - 只改出现的字段（覆盖），不累加
 *   - `#原石<1..12>` 让给 genshin 的月份查询，带空格或多字段则是我们的
 *   - `#清空` 只清点名的那几个字段
 */
import "./env.mjs"
import assert from "node:assert/strict"
import {
  MAX_VALUE,
  PINK_KIND,
  clearPink,
  mergePink,
  parsePinkMessage,
  pinkPulls,
} from "../modules/gacha/parse.js"
import { createChecker, must } from "./_helper.mjs"

const { check, finish } = createChecker("粉球计算器")

const parse = msg => parsePinkMessage(msg)

check("连写与空格写法等价", () => {
  const a = parse("#粉球20 原石15000 星辉20")
  const b = parse("#粉球 20 原石 15000 星辉 20")
  must(a.kind === PINK_KIND.pink, `连写应解析成 pink，实际 ${a.kind}`)
  must(b.kind === PINK_KIND.pink, `空格应解析成 pink，实际 ${b.kind}`)
  assert.deepEqual(a.values, { 粉球: 20, 原石: 15000, 星辉: 20 })
  assert.deepEqual(b.values, a.values)
})

check("字段顺序任意，单字段也可", () => {
  assert.deepEqual(parse("#星辉20 粉球5").values, { 星辉: 20, 粉球: 5 })
  assert.deepEqual(parse("#原石 15000").values, { 原石: 15000 })
  assert.deepEqual(parse("#结晶100").values, { 结晶: 100 })
})

check("`#原石<1..12>` 让给 genshin 的月份查询", () => {
  for (const msg of ["#原石1", "#原石3", "#原石12"]) {
    must(parse(msg).kind === PINK_KIND.yield, `「${msg}」应让行，实际 ${parse(msg).kind}`)
  }
})

check("带空格或多字段的原石都归我们", () => {
  must(parse("#原石 3").kind === PINK_KIND.pink, "#原石 3 应归我们")
  must(parse("#原石3 粉球20").kind === PINK_KIND.pink, "多字段应归我们")
  must(parse("#原石0").kind === PINK_KIND.pink, "0 不是月份，应归我们")
  must(parse("#原石13").kind === PINK_KIND.pink, "13 越界，应归我们")
})

check("不属于本模块的消息返回 none", () => {
  for (const msg of ["#组队 周本", "#原石任务", "#原石统计", "#原石三月", "#粉球"]) {
    must(parse(msg).kind === PINK_KIND.none, `「${msg}」不该被认领，实际 ${parse(msg).kind}`)
  }
})

check("重复字段与超上限一律判非法", () => {
  must(parse("#粉球20 粉球30").kind === PINK_KIND.invalid, "重复字段应非法")
  must(parse(`#原石${MAX_VALUE + 1}`).kind === PINK_KIND.invalid, "超上限应非法")
  must(parse("#粉球20abc").kind === PINK_KIND.invalid, "带杂字符应非法")
})

check("清空：只清点名的字段", () => {
  const one = parse("#清空粉球")
  must(one.kind === PINK_KIND.clear, `应解析成 clear，实际 ${one.kind}`)
  assert.deepEqual(one.fields, ["粉球"])
  assert.deepEqual(parse("#清空粉球 原石").fields, ["粉球", "原石"])
  assert.deepEqual(parse("#清空星辉").fields, ["星辉"])
  must(parse("#清空粉球 粉球").kind === PINK_KIND.invalid, "清空重复字段应非法")
})

check("查询命令", () => {
  must(parse("#我的粉球").kind === PINK_KIND.query, "#我的粉球 应为 query")
})

check("覆盖：只改出现的字段", () => {
  const before = { 粉球: 30, 原石: 12000, 结晶: 0, 星辉: 40 }
  assert.deepEqual(mergePink(before, { 粉球: 20 }), { 粉球: 20, 原石: 12000, 结晶: 0, 星辉: 40 })
  assert.deepEqual(mergePink(before, { 原石: 15000, 星辉: 20 }), { 粉球: 30, 原石: 15000, 结晶: 0, 星辉: 20 })
})

check("清空：被点名的置 0，其余不动", () => {
  const before = { 粉球: 30, 原石: 12000, 结晶: 0, 星辉: 40 }
  assert.deepEqual(clearPink(before, ["粉球"]), { 粉球: 0, 原石: 12000, 结晶: 0, 星辉: 40 })
  assert.deepEqual(clearPink(before, ["粉球", "原石"]), { 粉球: 0, 原石: 0, 结晶: 0, 星辉: 40 })
})

check("可抽数折算与余数", () => {
  const r = pinkPulls({ 粉球: 30, 原石: 12000, 结晶: 0, 星辉: 40 })
  must(r.total === 113, `应为 113，实际 ${r.total}（30 + 75 + 8）`)
  must(r.fromStone === 75 && r.fromStarglitter === 8, "分项折算错")
  must(r.remainderStone === 0 && r.remainderStarglitter === 0, "余数应为 0")

  const odd = pinkPulls({ 粉球: 0, 原石: 150, 结晶: 10, 星辉: 7 })
  must(odd.fromStone === 1 && odd.remainderStone === 0, "150+10 应折 1 抽、余 0")
  must(odd.fromStarglitter === 1 && odd.remainderStarglitter === 2, "7 星辉应折 1 抽、余 2")
})

await finish()