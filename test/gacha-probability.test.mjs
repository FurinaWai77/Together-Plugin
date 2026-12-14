/**
 * `#抽卡概率`：参数解析与展示数据
 *
 * 只测纯函数（`modules/gacha/probability.js`），不起框架、不画图。
 * 抓的是设计文档 §二 / §三 里最容易做错的几条：
 *   - 默认角色、零垫、小保底、**明光未知**（按长期分布加权）
 *   - 明光只对角色、命定只对武器，给错池别直接判非法
 *   - 抽数 1–1500、垫抽角色 0–89 / 武器 0–79
 *   - 目标 k 命需要 k+1 份。角色只计重复获得，武器从第一份起计。
 */
import "./env.mjs"
import assert from "node:assert/strict"
import {
  MAX_PULLS,
  PROB_KIND,
  parseProbabilityMessage,
  percentText,
  probabilityBoard,
  stateOf,
  tierText,
} from "../modules/gacha/probability.js"
import { createChecker, must } from "./_helper.mjs"

const { check, finish } = createChecker("抽卡概率")

const parse = msg => parseProbabilityMessage(msg)

check("默认值：角色、零垫、小保底、明光未知", () => {
  const parsed = parse("#抽卡概率 180")
  must(parsed.kind === PROB_KIND.probability, `应解析成 probability，实际 ${parsed.kind}`)
  must(parsed.pulls === 180, "抽数")
  must(parsed.pool === "角色", "默认角色池")
  must(parsed.pity === 0 && parsed.guaranteed === false, "默认零垫小保底")
  must(parsed.mystic === undefined, "默认明光未知")
  must(!("c" in stateOf(parsed)), "明光未知时不应给模型传 c")
})

check("参数：垫抽、大保底、明光、命定、目标", () => {
  const role = parse("#抽卡概率 180 垫30 大保底 明光1 2命")
  must(role.pity === 30 && role.guaranteed === true, "垫与大保底")
  must(role.mystic === 1 && role.target === 2, "明光与目标命座")
  must(stateOf(role).c === 1, "明光应转成模型的 c")

  const weapon = parse("#抽卡概率 180 武器 垫50 命定1 精2")
  must(weapon.pool === "武器" && weapon.fate === 1 && weapon.target === 2, "武器参数")
  must(stateOf(weapon).fate === 1, "命定应转成模型的 fate")
})

check("池别与专属参数必须匹配", () => {
  must(parse("#抽卡概率 180 武器 明光1").kind === PROB_KIND.invalid, "武器不能带明光")
  must(parse("#抽卡概率 180 命定1").kind === PROB_KIND.invalid, "角色不能带命定")
  for (const input of ["角色 精2", "精2", "武器 2命", "2命 武器"]) {
    must(parse(`#抽卡概率 180 ${input}`).kind === PROB_KIND.invalid, `目标与池别不符：${input}`)
  }
  must(parse("#抽卡概率 180 精2 武器").target === 2, "池别可写在目标之后")
})

check("范围：抽数、垫抽、明光、目标", () => {
  must(MAX_PULLS === 1500, "上限应为 1500")
  for (const msg of [
    "#抽卡概率 0",
    "#抽卡概率 1501",
  ]) {
    must(parse(msg).kind === PROB_KIND.invalid, `「${msg}」应判非法`)
  }
  must(parse("#抽卡概率 180 垫89 1命").kind === PROB_KIND.probability, "角色垫 89 合法")
  must(parse("#抽卡概率 180 垫90").kind === PROB_KIND.invalid, "角色垫 90 越界")
  must(parse("#抽卡概率 180 武器 垫80").kind === PROB_KIND.invalid, "武器垫 80 越界")
  must(parse("#抽卡概率 180 明光4").kind === PROB_KIND.invalid, "明光 4 越界")
  must(parse("#抽卡概率 180 武器 命定2").kind === PROB_KIND.invalid, "命定 2 越界")
  must(parse("#抽卡概率 180 7命").kind === PROB_KIND.invalid, "7 命越界")
  must(parse("#抽卡概率 180 武器 精6").kind === PROB_KIND.invalid, "精 6 越界")
})

check("非法输入：空参数、未知词、重复项", () => {
  for (const msg of [
    "#抽卡概率",
    "#抽卡概率 180 抽奖",
    "#抽卡概率 180 垫10 垫20",
    "#抽卡概率 180 2命 3命",
    "#抽卡概率 180 角色 武器",
    "#抽卡概率 180 大保底 大保底",
    "#抽卡概率 别的",
  ]) {
    must(parse(msg).kind === PROB_KIND.invalid, `「${msg}」应判非法`)
  }
  must(parse("#组队").kind === PROB_KIND.none, "别的命令应返回 none")
})

check("百分比文案：一位小数、整数不带小数点", () => {
  must(percentText(0.52577) === "52.6%", "四舍五入到一位")
  must(percentText(0.1) === "10%", "整数不带小数点")
  must(percentText(0) === "0%", "零")
})

check("份数折算：角色 k 份 = k−1 命，武器 k 份 = 精 k", () => {
  must(tierText("角色", 3) === "2 命", "3 份 = 2 命")
  must(tierText("角色", 1) === "0 命", "1 份 = 0 命")
  must(tierText("武器", 2) === "精 2", "武器按精练")
  must(tierText("角色", 0) === "未获得", "零份")
})

check("180 抽角色：一行一个命座，右列是拿到它的概率", () => {
  const board = probabilityBoard(parse("#抽卡概率 180"))
  /** 0–6 命 + 平均；0 命意为「至少 1 个」 */
  assert.deepEqual(board.rows.map(row => row.label), [
    "0 命",
    "1 命",
    "2 命",
    "3 命",
    "4 命",
    "5 命",
    "6 命",
    "平均",
  ])
  assert.deepEqual(board.rows.map(row => row.value), ["100%", "52.6%", "10.5%", "1.2%", "0.1%", "0%", "0%", "0.6 命"])
  must(board.rows.at(-1).label === "平均", "最后一行应为平均")
})

check("设了目标：只在对应命座那行加「（目标）」", () => {
  const board = probabilityBoard(parse("#抽卡概率 180 2命"))
  const row = board.rows.find(item => item.label.includes("目标"))
  must(row, "应有一行标出目标")
  must(row.label === "2 命（目标）", `目标行应为「2 命（目标）」，实际 ${row.label}`)
  must(row.value === "10.5%", `目标行概率应为 10.5%，实际 ${row.value}`)
  /** 不再有单独的目标行，避免和命座行撞车 */
  must(board.rows.filter(item => item.label.includes("目标")).length === 1, "目标标记只应出现一次")
})

check("武器池：按精炼分行", () => {
  const board = probabilityBoard(parse("#抽卡概率 180 武器"))
  must(board.subtitle.includes("武器池"), "副标题应标武器池")
  assert.deepEqual(board.rows.slice(0, 5).map(row => row.label), ["精 1", "精 2", "精 3", "精 4", "精 5"])
  assert.deepEqual(board.rows.at(-1).value, "精 1.7")
})

check("平均显示命座（下限 0），武器按精炼", () => {
  const average = args => probabilityBoard(parse(`#抽卡概率 ${args}`)).rows.at(-1).value
  assert.deepEqual(average("1"), "0 命")
  assert.deepEqual(average("1 垫89 大保底"), "0 命")
  assert.deepEqual(average("1500"), "15.2 命")
  assert.deepEqual(average("180 武器"), "精 1.7")
})

check("120 抽可能未获得角色，也可能获得多次，平均行要计入后者", () => {
  const board = probabilityBoard(parse("#抽卡概率 120 2命"))
  assert.equal(board.rows[0].value, "73.4%")
  assert.equal(board.rows[1].value, "16%")
  assert.equal(board.rows.at(-1).value, "0.2 命")
})

check("按完整精度折算命座，最后一步才取一位小数", () => {
  const board = probabilityBoard(parse("#抽卡概率 120 垫30 明光2"))
  assert.equal(board.rows.at(-1).value, "0.3 命")
})

check("武器从第一把开始计算精炼，保留上限之外的期望值", () => {
  const board = probabilityBoard(parse("#抽卡概率 120 武器"))
  assert.equal(board.rows.at(-1).value, "精 0.9")
  assert.equal(probabilityBoard(parse("#抽卡概率 1500 武器")).rows.at(-1).value, "精 16.9")
})

check("下一金的保证要区分武器大保底和定轨", () => {
  const board = args => probabilityBoard(parse(`#抽卡概率 1 武器 垫79 ${args}`))
  const guaranteed = board("大保底")
  const fate = board("命定1")
  must(guaranteed.subtitle.includes("下一金必为当期 UP"), "大保底只保证两把 UP 中的一把")
  assert.deepEqual(guaranteed.rows[0].value, "50%")
  must(fate.subtitle.includes("下一金必为定轨武器"), "命定 1 才保证目标")
  assert.deepEqual(fate.rows[0].value, "100%")
  must(fate.tip.includes("估算，非游戏内保证"), "保留估算说明")
})

await finish()
