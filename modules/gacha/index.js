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
import { PINK_KIND, clearPink, mergePink, parsePinkMessage } from "./parse.js"
import { mutateUser, readUser } from "./store.js"
import { pinkQueryText } from "./text.js"
import { pinkData } from "./view.js"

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