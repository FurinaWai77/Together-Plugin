/**
 * 十连：抽卡 + 命名（纯函数，随机源由调用方注入）
 *
 * 抽卡本身复用 `model.js` 的 `ten()`（与概率计算共用五星曲线与保底状态），
 * 这里只补两件事：
 *   1. 把「几星、中没中」翻译成具体的角色 / 武器名
 *   2. 把各池状态挑好（角色共享明光与大小保底，武器单独定轨）
 *
 * 卡池缺失时 `currentPool()` 返回 null，调用方暂停模拟，不借旧池推进新档。
 */
import { ten } from "./model.js"
import { STANDARD } from "./pool.js"

/** 从名单里随机取一个（名单为空时给占位名） */
const pick = (list, random, fallback = "未知道具") =>
  Array.isArray(list) && list.length ? list[Math.floor(random() * list.length) % list.length] : fallback

/**
 * 一次十连的结果
 *
 * @param {object} opts
 * @param {object} opts.state 该池的保底状态（`sim-store.stateOf`）
 * @param {object} opts.entry 当期卡池（`pool.currentPool`）
 * @param {number} opts.target 第几个 UP（0 起）
 * @param {() => number} [opts.random]
 * @returns {{draws: {stars:number, name:string, art?:string}[], next: object}}
 */
export function drawTen({ state, entry, target = 0, random = Math.random }) {
  const pool = state.pool
  const { draws, next } = ten(state, random)

  const names = draws.map(draw => {
    if (draw.stars === 5) {
      if (pool === "角色") {
        const name = draw.hit ? entry.char5[target] ?? entry.char5[0] : pick(STANDARD.char5, random)
        return { stars: 5, name, hit: Boolean(draw.hit) }
      }
      /** 武器：命中定轨 / 另一把 UP / 常驻 */
      if (draw.hit) return { stars: 5, name: entry.weapon5[target] ?? entry.weapon5[0], hit: true }
      if (!draw.guaranteed) {
        const other = entry.weapon5.length > 1 ? (target + 1) % entry.weapon5.length : target
        return { stars: 5, name: entry.weapon5[other] ?? entry.weapon5[0], hit: false }
      }
      return { stars: 5, name: pick(STANDARD.weapon5, random), hit: false }
    }
    if (draw.stars === 4) {
      const list = pool === "角色" ? entry.char4 : entry.weapon4
      return { stars: 4, name: pick(list, random) }
    }
    return { stars: 3, name: pick(STANDARD.weapon3, random) }
  })

  return {
    draws: names,
    next: { ...next, pool, period: entry.period, target },
  }
}

/** 结果概览：几个五星、几个四星（页头用） */
export function summarize(draws) {
  const five = draws.filter(draw => draw.stars === 5)
  const four = draws.filter(draw => draw.stars === 4)
  return {
    five: five.length,
    four: four.length,
    /** 有五星时把名字带上，页头好认 */
    fiveNames: five.map(draw => draw.name),
  }
}