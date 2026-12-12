/**
 * 十连：抽卡 + 命名 + 卡面（纯函数，随机源由调用方注入）
 *
 * 池别与原插件一致，共三种：
 *   - `角色`：限定角色池（第二个 UP 用 `2` 或 `角色2` 指定）
 *   - `武器`：限定武器池
 *   - `常驻`：常驻池 —— **五星 50/50 角色/武器、没有 UP、没有明光与定轨**
 *
 * 四星也照原插件：50% 角色、50% 武器，从常驻名单里抽（角色池/武器池再并上当期 UP 四星）。
 * 顺序：星级降序，同星级角色在武器前（原插件 `orderBy(["star","type"], ["desc","asc"])`）。
 */
import { fiveRate, ten } from "./model.js"
import { roleInfo, STANDARD, weaponInfo } from "./pool.js"

/** 从名单里随机取一个（名单为空时给占位名） */
const pick = (list, random, fallback = "未知道具") =>
  Array.isArray(list) && list.length ? list[Math.floor(random() * list.length) % list.length] : fallback

/** 五星光效变体：原版有 1..7 七张 shadow-5-N.png */
const shadowVariant = random => 1 + Math.floor(random() * 7)

/** 合并名单并去重 */
const merge = (...lists) => [...new Set(lists.flat().filter(Boolean))]

/**
 * 常驻池的十连：没有 UP/明光/定轨，五星按角色曲线走
 *
 * 与 `model.ten()` 的区别只有「五星怎么判」——常驻没有大小保底，其余（四星保底、概率曲线）一致。
 */
function drawPermanent(state, random) {
  const draws = []
  let pity = Number(state.pity) || 0
  let pity4 = Number(state.pity4) || 0

  for (let i = 0; i < 10; i++) {
    pity += 1
    if (random() < fiveRate("角色", pity)) {
      pity = 0
      pity4 += 1
      draws.push({ stars: 5 })
      continue
    }
    pity4 += 1
    if (pity4 >= 10 || random() < 0.051) {
      pity4 = 0
      draws.push({ stars: 4 })
      continue
    }
    draws.push({ stars: 3 })
  }

  return { draws, next: { ...state, pool: "常驻", pity, pity4 } }
}

/**
 * 一次十连
 *
 * @param {object} opts
 * @param {object} opts.state 该池的保底状态（`sim-store.stateOf`）
 * @param {object|null} opts.entry 当期卡池；常驻池不需要
 * @param {number} opts.target 第几个 UP（0 起）
 * @param {() => number} [opts.random]
 * @returns {{cards: object[], next: object}}
 */
export function drawTen({ state, entry = null, target = 0, random = Math.random }) {
  const pool = state.pool
  const result = pool === "常驻" ? drawPermanent(state, random) : ten(state, random)
  const draws = result.draws

  /** 四星池：当期 UP ∪ 常驻名单（原插件是「常驻名单减去 UP」，并集分布等价、实现更稳） */
  const role4 = pool === "角色" && entry ? merge(entry.char4, STANDARD.role4) : STANDARD.role4
  const weapon4 = pool === "武器" && entry ? merge(entry.weapon4, STANDARD.weapon4) : STANDARD.weapon4

  /** 「N抽」= 这一抽在该池垫了第几次；出五星后归零 */
  let pityCounter = Number(state.pity) || 0

  const cards = draws.map(draw => {
    pityCounter += 1
    const card = { stars: draw.stars, type: "weapon", name: "", art: "", elementIcon: "" }

    if (draw.stars === 5) {
      card.num = pityCounter
      card.rand = shadowVariant(random)
      pityCounter = 0

      if (pool === "常驻") {
        /** 常驻：50% 角色 / 50% 武器 */
        if (random() < 0.5) {
          card.type = "role"
          card.name = pick(STANDARD.role5, random)
        } else {
          card.name = pick(STANDARD.weapon5, random)
        }
      } else if (pool === "角色") {
        card.type = "role"
        card.name = draw.hit ? entry.char5[target] ?? entry.char5[0] : pick(STANDARD.role5, random)
      } else if (draw.hit) {
        card.name = entry.weapon5[target] ?? entry.weapon5[0]
      } else if (!draw.guaranteed) {
        const other = entry.weapon5.length > 1 ? (target + 1) % entry.weapon5.length : target
        card.name = entry.weapon5[other] ?? entry.weapon5[0]
      } else {
        card.name = pick(STANDARD.weapon5, random)
      }
    } else if (draw.stars === 4) {
      /** 四星：50% 角色 / 50% 武器 */
      if (random() < 0.5) {
        card.type = "role"
        card.name = pick(role4, random)
      } else {
        card.name = pick(weapon4, random)
      }
    } else {
      card.name = pick(STANDARD.weapon3, random)
    }

    /** 卡面与元素图标：角色走角色资料，武器走武器资料 */
    const info = card.type === "role" ? roleInfo(card.name) : weaponInfo(card.name)
    card.art = info.art ?? ""
    card.elementIcon = info.elementIcon ?? ""
    return card
  })

  /**
   * 出图顺序（照原插件 `orderBy(["star","type"], ["desc","asc"])`）：
   * 星级降序 → 同星级角色在武器前 → 组内保持抽到的先后（稳定排序）。
   */
  cards.sort((a, b) => b.stars - a.stars || (a.type === b.type ? 0 : a.type === "role" ? -1 : 1))

  return { cards, next: { ...result.next, pool, period: entry?.period ?? state.period ?? "", target } }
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