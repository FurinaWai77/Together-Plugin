/**
 * 抽卡模块的业务编排
 *
 * 这一层是唯一会 `throw ValidationError` 的地方；参数非法不抛错也不回复，
 * 直接 `return true` 静默（设计文档 §二）。
 */
import { config } from "../../components/config.js"
import { REG } from "../../components/constants.js"
import { log } from "../../components/logger.js"
import { renderImageOnly, TPL } from "../../components/render.js"
import { loadPeriods, pickCurrent, remainingDays } from "./calendar.js"
import { saveTable } from "./income.js"
import { PINK_KIND, clearPink, mergePink, parsePinkMessage } from "./parse.js"
import { currentPool } from "./pool.js"
import { PROB_KIND, parseProbabilityMessage, probabilityBoard } from "./probability.js"
import { DATA_VERSION, VERSIONS, versionAt } from "./rules.js"
import { SETTING_KIND, applySettings, parseSettingsMessage, settingsSummary } from "./settings.js"
import { readTenState, remainingOf, stateOf, writeTenState } from "./sim-store.js"
import { defaultGacha, mutateUser, readUser } from "./store.js"
import { drawTen } from "./ten.js"
import { pinkQueryText } from "./text.js"
import { pinkData, saveData, settingsData, tenData } from "./view.js"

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
  /** 卡池数据没跟上时，按 42 天版本周期推算当期与剩余天数 */
  const scheduled = versionAt(now)
  if (scheduled && VERSIONS[scheduled.version]) {
    return { version: scheduled.version, days: scheduled.remainingDays }
  }
  return { version: DATA_VERSION, days: VERSIONS[DATA_VERSION].days, fallback: true }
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

/** 正在出图的十连（群 + 人）：重复请求静默结束（设计文档 §五.4） */
const pendingTen = new Set()
// 图已发出但存档失败，不能拿旧保底再抽。只暂停这个群的本人，核对后重载插件。
const unrecordedTen = new Set()

/**
 * 解析十连命令
 *
 * 照 genshin 插件：`武器` / `常驻` / `2` 可以出现在「十连」两侧任意位置，
 * 关键词决定池别，数字决定第几个 UP（0 起；**缺省第 1 个**，写 `2` 才抽第二个）。
 */
export function parseTen(msg) {
  const text = String(msg ?? "").trim()
  if (!REG.gachaTen.test(text)) return null
  const pools = text.match(/角色|武器|常驻/g) ?? []
  const numbers = text.match(/[12]/g) ?? []
  if (pools.length > 1 || numbers.length > 1 || (text.match(/池/g) ?? []).length > 1) return null
  const pool = pools[0] ?? "角色"
  if (pool === "常驻" && numbers.length) return null
  return { pool, target: numbers[0] === "2" ? 1 : 0 }
}

/**
 * `#十连`：模拟十连
 *
 * 流程与失败语义按设计文档 §五.4：
 *   登记处理中 → 读档核余量 → 内存模拟 → 出图成功后才扣次与推进状态。
 * 出图失败不扣次、不推进；已送达但保存失败时记下待核对的结果，不自动重发。
 */
export async function ten(ctx, e, msg) {
  const parsed = parseTen(msg)
  if (!parsed) return REG.gachaTen.test(String(msg ?? "").trim())

  const gid = String(ctx?.groupId ?? "").trim()
  /** 十连仅群内使用 */
  if (!gid) return false
  const qq = qqOf(e)
  if (!qq) return true

  const key = `${gid}:${qq}`
  if (pendingTen.has(key)) return true
  if (unrecordedTen.has(key)) {
    await ctx.reply("上次十连的存档需要核对，已暂停你在本群的模拟。请联系机器人主人。")
    return true
  }
  pendingTen.add(key)
  try {
    /** 常驻池不需要当期卡池数据（名单在本地） */
    const entry = parsed.pool === "常驻" ? null : await currentPool()
    if (parsed.pool !== "常驻" && !entry) {
      await ctx.reply("当前卡池数据没读到，十连先不开。")
      return true
    }

    /** 状态在 Redis（key `Yz:Compass:gacha:<gid>:<qq>`，14 天过期），Redis 不在场时回落文件 */
    const user = await readTenState(gid, qq)
    /** 三种池共用一个计数，主人也不豁免 */
    const remaining = remainingOf(user, config?.gacha?.simDaily)
    if (remaining <= 0) {
      await ctx.reply("今天没球了，抽抽你的")
      return true
    }

    const { target } = parsed
    const result = drawTen({ state: stateOf(user.state, parsed.pool), entry, target })
    if (!result) {
      await ctx.reply("所选卡池的 UP 数据不完整，本次未抽取。")
      return true
    }
    const { cards, next } = result

    /** 页头：群名片 + 距上次五星的抽数 + 池名 / 定轨命定（照原版） */
    const nickname = String(e?.sender?.card || e?.sender?.nickname || e?.nickname || `QQ ${qq.slice(-4)}`)
    const header = {
      name: nickname,
      info: `累计「${next.pity}抽」`,
      isWeapon: parsed.pool === "武器",
      /** 三种池别对应原插件的三种页头：角色池：X / 武器（定轨+命定）/ 常驻池 */
      poolName:
        parsed.pool === "常驻"
          ? "常驻池"
          : parsed.pool === "角色"
            ? `角色池：${entry.char5[target]}`
            : "",
      bingWeapon: parsed.pool === "武器" ? entry.weapon5[target] ?? "" : "",
      lifeNum: next.fate ?? 0,
    }

    const sent = await renderImageOnly(ctx, e, TPL.gachaTen, () => tenData(cards, header))
    /** 图没发出去：不扣次、不推进 */
    if (!sent) return true

    // 同一群的同一人仍在处理中，使用抽取时的档案，避免送达后再次读 Redis。
    const updated = { day: user.day, count: user.count + 1, state: { ...user.state, [parsed.pool]: next } }
    if (!await writeTenState(gid, qq, updated)) {
      unrecordedTen.add(key)
      log("error", `[Compass] 十连已送达，存档失败待核对：群尾号 ${gid.slice(-4)}，用户尾号 ${qq.slice(-4)}，${parsed.pool}池，第 ${updated.count} 次`)
    }
    return true
  } finally {
    pendingTen.delete(key)
  }
}

/** `#攒抽`：四档 × 版本列表，外加激励两行 */
export async function save(ctx, e) {
  const qq = qqOf(e)
  const data = qq ? readUser(qq) : defaultGacha()
  const current = await currentPeriod()
  const table = saveTable({ currentVersion: current.version, remainingDays: current.days, save: data.save })
  return renderImageOnly(ctx, e, TPL.gachaSave, () => saveData(table, current.version, current.fallback))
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
