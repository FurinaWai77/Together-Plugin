/**
 * 十连：抽卡 + 命名 + 卡面（纯函数，随机源由调用方注入）
 *
 * 抽卡复用 `model.js` 的 `ten()`（与概率计算共用五星曲线与保底状态）；
 * 这里把「几星、中没中」翻译成具体的角色 / 武器名，并补齐原版卡面需要的
 * 元素图标、卡面地址、第几抽出与五星光效变体（设计文档 §五）。
 *
 * 「已拥有」一律按否处理：本插件不读游戏账号，所以不出现压暗与星尘/星辉印章。
 */
import { ten } from "./model.js"
import { roleInfo, STANDARD, weaponInfo } from "./pool.js"

/** 从名单里随机取一个（名单为空时给占位名） */
const pick = (list, random, fallback = "未知道具") =>
  Array.isArray(list) && list.length ? list[Math.floor(random() * list.length) % list.length] : fallback

/** 五星光效变体：原版有 1..7 七张 shadow-5-N.png */
const shadowVariant = random => 1 + Math.floor(random() * 7)

/**
 * 一次十连
 *
 * @param {object} opts
 * @param {object} opts.state 该池的保底状态（`sim-store.stateOf`）
 * @param {object} opts.entry 当期卡池（`pool.currentPool`）
 * @param {number} opts.target 第几个 UP（0 起）
 * @param {() => number} [opts.random]
 * @returns {{cards: object[], next: object}}
 */
export function drawTen({ state, entry, target = 0, random = Math.random }) {
  const pool = state.pool
  const { draws, next } = ten(state, random)

  /** 「N抽」= 这一抽在该池垫了第几次；出五星后归零 */
  let pityCounter = Number(state.pity) || 0

  const cards = draws.map(draw => {
    pityCounter += 1
    const card = { stars: draw.stars, type: "weapon", name: "", art: "", elementIcon: "" }

    if (draw.stars === 5) {
      card.num = pityCounter
      card.rand = shadowVariant(random)
      pityCounter = 0

      if (pool === "角色") {
        card.type = "role"
        card.name = draw.hit ? entry.char5[target] ?? entry.char5[0] : pick(STANDARD.char5, random)
      } else if (draw.hit) {
        card.name = entry.weapon5[target] ?? entry.weapon5[0]
      } else if (!draw.guaranteed) {
        const other = entry.weapon5.length > 1 ? (target + 1) % entry.weapon5.length : target
        card.name = entry.weapon5[other] ?? entry.weapon5[0]
      } else {
        card.name = pick(STANDARD.weapon5, random)
      }
    } else if (draw.stars === 4) {
      if (pool === "角色") {
        card.type = "role"
        card.name = pick(entry.char4, random)
      } else {
        card.name = pick(entry.weapon4, random)
      }
    } else {
      card.name = pick(STANDARD.weapon3, random)
    }

    /** 卡面与元素图标：角色走角色资料，武器走武器资料 */
    const info = card.type === "role" ? roleInfo(card.name) : weaponInfo(card.name)
    card.art = info.art ?? ""
    card.elementIcon = info.elementIcon ?? ""
    if (card.type === "role" && !card.elementIcon) card.elementIcon = ""
    return card
  })

  /**
   * 出图顺序：**五星在前、四星居中、三星在后**，同星级内保持抽到的先后
   * （`Array.prototype.sort` 是稳定排序，所以组内顺序不会乱）
   */
  cards.sort((a, b) => b.stars - a.stars)

  return { cards, next: { ...next, pool, period: entry.period, target } }
}

/** 结果概览：几个五星、几个四星（套件与调试用） */
export function summarize(cards) {
  const five = cards.filter(card => card.stars === 5)
  const four = cards.filter(card => card.stars === 4)
  return {
    five: five.length,
    four: four.length,
    fiveNames: five.map(card => card.name),
  }
}