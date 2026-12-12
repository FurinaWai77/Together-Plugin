/**
 * 抽卡模块的业务编排
 *
 * 目前只有粉球计算器（0.10.0 第一块）。`#攒抽` / `#攒抽设置` / `#抽卡概率`
 * 按 `docs/模块-抽卡设计.md` 的顺序后续接入，本文件保持「一个出口一个函数」。
 *
 * 这一层是唯一会 `throw ValidationError` 的地方；参数非法不抛错也不回复，
 * 直接 `return true` 静默（设计文档 §二）。
 */
import { config } from "../../components/config.js"
import { renderImageOnly, TPL } from "../../components/render.js"
import { loadPeriods, pickCurrent, remainingDays } from "./calendar.js"
import { saveTable } from "./income.js"
import { PINK_KIND, clearPink, mergePink, parsePinkMessage } from "./parse.js"
import { currentPool } from "./pool.js"
import { PROB_KIND, parseProbabilityMessage, probabilityBoard } from "./probability.js"
import { DATA_VERSION, VERSIONS } from "./rules.js"
import { SETTING_KIND, applySettings, parseSettingsMessage, settingsSummary } from "./settings.js"
import { mutateTenState, readTenState, remainingOf, stateOf } from "./sim-store.js"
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

/** 正在出图的十连（群 + 人）：重复请求静默结束（设计文档 §五.4） */
const pendingTen = new Set()

/**
 * 解析十连命令
 *
 * 照 genshin 插件：`武器` / `常驻` / `2` 可以出现在「十连」两侧任意位置，
 * 关键词决定池别，数字决定第几个 UP（0 起；**缺省第 1 个**，写 `2` 才抽第二个）。
 */
export function parseTen(msg) {
  const text = String(msg ?? "").trim().replace(/^#/, "")
  if (!/^(?:角色|武器|池|常驻|[12])*十连(?:角色|武器|池|常驻|[12])*$/.test(text)) return null

  const pool = text.includes("武器") ? "武器" : text.includes("常驻") ? "常驻" : "角色"
  const order = /[12]/.exec(text)?.[0]
  /** 缺省抽第 1 个 UP（用户 2026-12-13 定；写 2 才抽第二个） */
  const target = pool === "常驻" ? 0 : order ? Number(order) - 1 : 0
  return { pool, target }
}

/**
 * `#十连`：模拟十连
 *
 * 流程与失败语义按设计文档 §五.4：
 *   登记处理中 → 读档核余量 → 内存模拟 → 出图成功后才扣次与推进状态。
 * 出图失败不扣次、不推进；发送成功但落盘失败则这次不推进（下次重新读档）。
 */
export async function ten(ctx, e, msg) {
  const parsed = parseTen(msg)
  if (!parsed) return false

  const gid = String(ctx?.groupId ?? "").trim()
  /** 十连仅群内使用 */
  if (!gid) return false
  const qq = qqOf(e)
  if (!qq) return true

  const key = `${gid}:${qq}`
  if (pendingTen.has(key)) return true
  pendingTen.add(key)
  try {
    /** 常驻池不需要当期卡池数据（名单在本地） */
    const entry = parsed.pool === "常驻" ? null : await currentPool()
    if (parsed.pool !== "常驻" && !entry) {
      await ctx.reply("当前卡池数据没读到，十连先不开。")
      return true
    }

    /** 状态在 Redis（key `Yz:Together:gacha:<gid>:<qq>`，14 天过期），Redis 不在场时回落文件 */
    const user = await readTenState(gid, qq)
    /** 三种池共用一个计数，主人也不豁免 */
    const remaining = remainingOf(user, config?.gacha?.simDaily)
    if (remaining <= 0) {
      await ctx.reply("今天没球了，抽抽你的")
      return true
    }

    const list = parsed.pool === "武器" ? entry?.weapon5 ?? [] : entry?.char5 ?? []
    const target = list.length ? Math.min(Math.max(parsed.target, 0), list.length - 1) : 0
    const { cards, next } = drawTen({ state: stateOf(user.state, parsed.pool), entry, target })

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
            ? `角色池：${entry.char5[target] ?? entry.char5[0]}`
            : "",
      bingWeapon: parsed.pool === "武器" ? entry.weapon5[target] ?? "" : "",
      lifeNum: next.fate ?? 0,
    }

    const sent = await renderImageOnly(ctx, e, TPL.gachaTen, () => tenData(cards, header))
    /** 图没发出去：不扣次、不推进 */
    if (!sent) return true

    await mutateTenState(gid, qq, saved => {
      saved.count = (Number(saved.count) || 0) + 1
      saved.state = { ...(saved.state ?? {}), [parsed.pool]: next }
      return saved
    })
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