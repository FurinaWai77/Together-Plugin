/**
 * 抽卡模块的业务编排
 *
 * 目前只有粉球计算器（0.10.0 第一块）。`#攒抽` / `#攒抽设置` / `#抽卡概率`
 * 按 `docs/模块-抽卡设计.md` 的顺序后续接入，本文件保持「一个出口一个函数」。
 *
 * 这一层是唯一会 `throw ValidationError` 的地方；参数非法不抛错也不回复，
 * 直接 `return true` 静默（设计文档 §二）。
 */
import { renderImageOnly, TPL } from "../../components/render.js"
import { loadPeriods, pickCurrent, remainingDays } from "./calendar.js"
import { saveTable } from "./income.js"
import { PINK_KIND, clearPink, mergePink, parsePinkMessage } from "./parse.js"
import { PROB_KIND, parseProbabilityMessage, probabilityBoard } from "./probability.js"
import { DATA_VERSION, VERSIONS } from "./rules.js"
import { SETTING_KIND, applySettings, parseSettingsMessage, settingsSummary } from "./settings.js"
import { defaultGacha, mutateUser, readUser } from "./store.js"
import { pinkQueryText } from "./text.js"
import { pinkData, saveData, settingsData } from "./view.js"

/** 发命令的人 */
const qqOf = e => String(e?.user_id ?? e?.sender?.user_id ?? "").trim()

/**
 * `#粉球 …` / `#清空…` / `#我的粉球`
 *
 * @returns {Promise<boolean>} 是否已处理（让行时 false，静默时 true）
 */
export async function pink(ctx, e, msg) {
  const parsed = parsePinkMessage(msg)

  /** 不是我们的，或要让给 genshin 的月份查询 */
  if (parsed.kind === PINK_KIND.none) return false
  if (parsed.kind === PINK_KIND.yield) return false

  /** 认领了但不合法：不回复 */
  if (parsed.kind === PINK_KIND.invalid) return true

  const qq = qqOf(e)
  if (!qq) return true

  if (parsed.kind === PINK_KIND.query) {
    await ctx.reply(pinkQueryText(readUser(qq).pink))
    return true
  }

  const next = await mutateUser(qq, async data => {
    const values =
      parsed.kind === PINK_KIND.clear
        ? clearPink(data.pink, parsed.fields)
        : mergePink(data.pink, parsed.values)
    data.pink = { ...values, updatedAt: Date.now() }
    return data.pink
  })

  /** 没抢到锁或写盘失败：这次不回复，也不出旧图 */
  if (!next) return true

  return renderImageOnly(ctx, e, TPL.gachaPink, () => pinkData(next))
}

/**
 * 当前版本与剩余天数
 *
 * miao 不在场或版本不在表里时，回落到表内最后一个版本并按整版算
 * —— 攒抽图不因为读不到日历就空白（软依赖，设计文档 D8）。
 */
async function currentPeriod(now = Date.now()) {
  const current = pickCurrent(await loadPeriods(), now)
  if (current && VERSIONS[current.version]) {
    return { version: current.version, days: remainingDays(current, now) }
  }
  return { version: DATA_VERSION, days: VERSIONS[DATA_VERSION].days }
}

/** `#抽卡概率`：目标概率与分档 */
export async function probabilityCalc(ctx, e, msg) {
  const parsed = parseProbabilityMessage(msg)
  if (parsed.kind === PROB_KIND.none) return false
  /** 认领了但不合法：不回复 */
  if (parsed.kind === PROB_KIND.invalid) return true

  let board
  try {
    board = probabilityBoard(parsed)
  } catch {
    /** 参数组合被模型拒绝（越界等）：同样静默 */
    return true
  }
  return renderImageOnly(ctx, e, TPL.gachaProbability, () => board)
}

/** `#攒抽`：四档 × 版本列表，外加激励两行 */
export async function save(ctx, e) {
  const qq = qqOf(e)
  const data = qq ? readUser(qq) : defaultGacha()
  const current = await currentPeriod()
  const table = saveTable({ currentVersion: current.version, remainingDays: current.days, save: data.save })
  return renderImageOnly(ctx, e, TPL.gachaSave, () => saveData(table, current.version))
}

/** `#攒抽设置`：无参数看明细，带参数改设置 */
export async function saveSettings(ctx, e, msg) {
  const parsed = parseSettingsMessage(msg)
  if (parsed.kind === SETTING_KIND.none) return false
  /** 认领了但不合法：不回复 */
  if (parsed.kind === SETTING_KIND.invalid) return true

  const qq = qqOf(e)
  const current = await currentPeriod()

  if (parsed.kind === SETTING_KIND.show) {
    const data = qq ? readUser(qq) : defaultGacha()
    return renderImageOnly(ctx, e, TPL.gachaSettings, () => settingsData(data.save, current))
  }

  if (!qq) return true
  const next = await mutateUser(qq, async data => {
    data.save = applySettings(data.save, parsed.patch)
    return data.save
  })
  if (!next) return true

  /** 改完回一行文本，不再出图（明细图留给无参数的查看） */
  const lines = settingsSummary(next).map(item => `${item.label}：${item.value}`)
  await ctx.reply(["已记下。", ...lines].join("\n"))
  return true
}