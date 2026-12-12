/**
 * 抽卡模块的参数解析（纯函数，不碰 IO）
 *
 * 只负责「一条消息属于哪种指令、参数是什么」，业务规则在 `index.js`。
 * 口径见 `docs/模块-抽卡设计.md` §二 / §四：
 *
 *   `#粉球20 原石15000 星辉20`  记录/覆盖（键值连写）
 *   `#原石 15000 粉球 20`       同上（键与值之间带空格）
 *   `#清空粉球 原石`            清空指定字段
 *   `#我的粉球`                 查询
 *
 * **`#原石<1..12>` 要让给 genshin**：那是它的「原石札记」月份查询
 * （`#原石3` = 查 3 月札记），见设计文档 §二 的归属表。
 */

/** 粉球计算器的四个字段 */
export const PINK_FIELDS = ["粉球", "原石", "星辉", "结晶"]

/** 单字段上限：挡住手滑与溢出，不影响真实数据 */
export const MAX_VALUE = 9_999_999

const FIELD_RE = /^(粉球|原石|星辉|结晶)$/
const PAIR_RE = /^(粉球|原石|星辉|结晶)(\d+)$/

/** 结果类型：`none` 不是本模块的消息；`yield` 命中但要让行 */
export const PINK_KIND = {
  none: "none",
  yield: "yield",
  invalid: "invalid",
  query: "query",
  clear: "clear",
  pink: "pink",
}

/**
 * 把 `#` 之后的正文拆成 `[字段, 数值]` 列表
 *
 * 两种写法都要认：`原石15000`（连写）与 `原石 15000`（空格分隔）。
 * 遇到不属于四字段的 token 直接返回 null —— 说明这条消息不是我们的。
 *
 * @param {string[]} tokens
 * @returns {[string, number][] | null}
 */
function readPairs(tokens) {
  const pairs = []
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    const pair = PAIR_RE.exec(token)
    if (pair) {
      pairs.push([pair[1], Number(pair[2])])
      continue
    }
    if (!FIELD_RE.test(token)) return null
    const value = tokens[i + 1]
    if (!/^\d+$/.test(value ?? "")) return null
    pairs.push([token, Number(value)])
    i += 1
  }
  return pairs
}

/**
 * 解析一条消息
 *
 * @param {string} msg 完整消息（以 `#` 开头）
 * @returns {{kind: string, fields?: string[], values?: Record<string, number>}}
 */
export function parsePinkMessage(msg) {
  const text = String(msg ?? "").trim()
  if (!text.startsWith("#")) return { kind: PINK_KIND.none }
  const body = text.slice(1)

  if (body === "我的粉球") return { kind: PINK_KIND.query }

  if (body.startsWith("清空")) {
    const m = /^(粉球|原石|星辉|结晶)((?:\s+(?:粉球|原石|星辉|结晶))*)$/.exec(body.slice(2))
    if (!m) return { kind: PINK_KIND.invalid }
    const fields = [m[1], ...m[2].trim().split(/\s+/).filter(Boolean)]
    if (new Set(fields).size !== fields.length) return { kind: PINK_KIND.invalid }
    return { kind: PINK_KIND.clear, fields }
  }

  const tokens = body.split(/\s+/).filter(Boolean)
  const pairs = readPairs(tokens)
  if (!pairs) {
    /**
     * 只有「字段 + 数字」开头才算我们认领的非法输入（`#粉球20abc`），
     * 静默吞掉不回复；`#原石任务` / `#原石三月` 这种交给 genshin。
     */
    return /^(?:粉球|原石|星辉|结晶)\d/.test(tokens[0] ?? "")
      ? { kind: PINK_KIND.invalid }
      : { kind: PINK_KIND.none }
  }
  if (new Set(pairs.map(pair => pair[0])).size !== pairs.length) return { kind: PINK_KIND.invalid }
  if (pairs.some(([, value]) => value > MAX_VALUE)) return { kind: PINK_KIND.invalid }

  /**
   * genshin 的月份查询：`#原石3` 这种「单字段、连写、1..12」的写法归它。
   * 带空格（`#原石 3`）或多字段（`#原石3 粉球20`）都是我们的。
   */
  if (
    pairs.length === 1 &&
    pairs[0][0] === "原石" &&
    /^原石\d+$/.test(body) &&
    pairs[0][1] >= 1 &&
    pairs[0][1] <= 12
  ) {
    return { kind: PINK_KIND.yield }
  }

  return { kind: PINK_KIND.pink, values: Object.fromEntries(pairs) }
}

/**
 * 合并并覆盖：只改出现的字段，其余沿用旧值
 *
 * @param {Record<string, number>} current
 * @param {Record<string, number>} patch
 * @returns {Record<string, number>}
 */
export function mergePink(current, patch) {
  const out = {}
  for (const field of PINK_FIELDS) out[field] = Number(current?.[field]) || 0
  for (const [field, value] of Object.entries(patch ?? {})) {
    if (PINK_FIELDS.includes(field)) out[field] = Number(value) || 0
  }
  return out
}

/**
 * 清空：被点名的字段置 0，其余不动
 *
 * @param {Record<string, number>} current
 * @param {string[]} fields
 * @returns {Record<string, number>}
 */
export function clearPink(current, fields) {
  const out = mergePink(current, {})
  for (const field of fields ?? []) if (PINK_FIELDS.includes(field)) out[field] = 0
  return out
}

/**
 * 当前可抽数
 *
 * `粉球 + ⌊(原石 + 结晶) / 160⌋ + ⌊星辉 / 5⌋`，星尘不参与
 * （星尘换来的球换完即计入「粉球」字段，见设计文档 §四）。
 *
 * @param {Record<string, number>} values
 */
export function pinkPulls(values) {
  const 粉球 = Number(values?.粉球) || 0
  const 原石 = Number(values?.原石) || 0
  const 结晶 = Number(values?.结晶) || 0
  const 星辉 = Number(values?.星辉) || 0
  return {
    粉球,
    fromStone: Math.floor((原石 + 结晶) / 160),
    fromStarglitter: Math.floor(星辉 / 5),
    total: 粉球 + Math.floor((原石 + 结晶) / 160) + Math.floor(星辉 / 5),
    remainderStone: (原石 + 结晶) % 160,
    remainderStarglitter: 星辉 % 5,
  }
}