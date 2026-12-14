/** 概率页与活动祈愿共用的模型。明光中间档是社区模型的估计。 */
const rules = {
  角色: { base: .006, soft: 74, step: .06, hard: 90, four: .051, fourUp: .5 },
  武器: { base: .007, soft: 63, step: .07, hard: 80, four: .06, fourUp: .75 },
}
const light = [.00018, .00018, .08986, 1]
const lose = light.map(q => (1 - q) / 2)
const weights = [(1 - lose[1]) / lose[0], 1, lose[1], lose[1] * lose[2]]
export const stationary = weights.map(w => w / weights.reduce((a, b) => a + b))

export function selectBanner(saved, period, target) {
  const fate = saved.pool === "武器" && period === saved.period && target === saved.target ? saved.fate : 0
  return { ...saved, period, target, fate }
}

export function fiveRate(pool, draw) {
  const { base, soft, step, hard } = rules[pool]
  return draw >= hard ? 1 : Math.min(1, base + Math.max(0, draw - soft + 1) * step)
}

export function outcomes({ pool, c, guaranteed, fate }) {
  if (pool === "武器") {
    if (fate) return [{ p: 1, hit: true, fate: 0, guaranteed: false }]
    const up = guaranteed ? 1 : .75
    return [
      { p: up / 2, hit: true, fate: 0, guaranteed: false },
      { p: up / 2, hit: false, fate: 1, guaranteed: false },
      { p: 1 - up, hit: false, fate: 1, guaranteed: true },
    ]
  }
  if (guaranteed) return [{ p: 1, hit: true, c, guaranteed: false }]
  const next = c === 3 ? 1 : Math.max(0, c - 1)
  return [
    { p: light[c], hit: true, c: next, captured: true, guaranteed: false },
    { p: lose[c], hit: true, c: next, guaranteed: false },
    { p: lose[c], hit: false, c: c + 1, guaranteed: true },
  ]
}

export function ten(state, random) {
  let next = { ...state }
  const draws = []
  for (let i = 0; i < 10; i++) {
    if (random() < fiveRate(next.pool, ++next.pity)) {
      let roll = random()
      const { p, hit, captured, ...fields } = outcomes(next).find(row => (roll -= row.p) < 0)
      next = { ...next, ...fields, pity: 0, pity4: next.pity4 + 1 }
      // 武器未中定轨可能是另一把 UP，也可能是常驻。只有常驻会留下大保底。
      draws.push({ stars: 5, hit, standard: !hit && fields.guaranteed, captured: Boolean(captured) })
    } else if (++next.pity4 >= 10 || random() < rules[next.pool].four) {
      const hit = next.guaranteed4 === true || random() < rules[next.pool].fourUp
      next.pity4 = 0
      next.guaranteed4 = !hit
      draws.push({ stars: 4, hit })
    } else draws.push({ stars: 3 })
  }
  return { next, draws }
}

// 先算每个五星出现的时间分布，再按五星次数推进 UP 状态。抽数和是否 UP 独立。
function waiting(pool, pity) {
  const pmf = []
  let rest = 1
  for (let i = pity + 1; rest > 0; i++) {
    const p = fiveRate(pool, i)
    pmf.push(rest * p)
    rest *= 1 - p
  }
  return pmf
}

export function probability(pulls, state) {
  const { pool, pity = 0, c, guaranteed = false, fate = 0 } = state
  if (!Number.isInteger(pulls) || pulls < 0 || pulls > 1500 || !rules[pool] ||
      !Number.isInteger(pity) || pity < 0 || pity >= rules[pool].hard ||
      (c !== undefined && (pool !== "角色" || !Number.isInteger(c) || c < 0 || c > 3)) ||
      ![0, 1].includes(fate) || (pool === "角色" && fate)) throw new RangeError("请检查抽数、保底和池别")
  let states = pool === "角色" && c === undefined
    ? stationary.map((mass, c) => ({ pool, guaranteed, c, mass, count: 0 }))
    : [{ pool, guaranteed, fate, c, mass: 1, count: 0 }]
  const pmf = waiting(pool, 0)
  let times = new Float64Array(pulls + 1)
  times[0] = 1
  let survival = 1, fives = 0
  const copies = new Float64Array(pulls + 1)
  for (let k = 0; survival > 0; k++) {
    const next = new Float64Array(pulls + 1)
    const wait = k === 0 ? waiting(pool, pity) : pmf
    for (let t = k; t < pulls; t++) {
      if (!times[t]) continue
      for (let i = 0; i < wait.length && t + i < pulls; i++) next[t + i + 1] += times[t] * wait[i]
    }
    const more = Math.min(survival, next.reduce((sum, v) => sum + v, 0))
    for (const s of states) copies[s.count] += (survival - more) * s.mass
    fives += more
    if (more < 1e-15) break
    const updated = new Map()
    for (const s of states) for (const branch of outcomes(s)) {
      if (!branch.p) continue
      const count = s.count + Number(branch.hit)
      const key = [count, branch.c, branch.guaranteed, branch.fate].join("/")
      if (!updated.has(key)) updated.set(key, { pool, ...branch, count, mass: 0 })
      updated.get(key).mass += s.mass * branch.p
    }
    states = [...updated.values()]
    survival = more
    times = next
  }
  const atLeast = Array.from(copies)
  for (let i = pulls - 1; i >= 0; i--) atLeast[i] += atLeast[i + 1]
  const average = copies.reduce((sum, p, i) => sum + p * i, 0)
  const tiers = [.1, .25, .5, .75, .9].map(level => atLeast.findLastIndex(p => p >= level))
  return { atLeast, average, tiers, fives }
}

export function plan(input, state = { pool: "角色" }, calculate = probability) {
  const { gems = 0, crystal = 0, wishes = 0, glitter = 0, dust = 0, redeemed = 0,
    futureGems = 0, futureWishes = 0, incentive = 0 } = input
  if (redeemed > 5 || Object.values(input).some(n => !Number.isSafeInteger(n) || n < 0)) throw new RangeError("请检查预算")
  const shop = Math.min(5 - redeemed, Math.floor(dust / 75))
  const owned = Math.floor((gems + crystal) / 160) + wishes + Math.floor(glitter / 5) + shop
  const total = Math.floor((gems + crystal + futureGems + incentive) / 160) + wishes + futureWishes + Math.floor(glitter / 5) + shop
  const budget = { shop, owned, future: total - owned, total }
  try {
    const result = calculate(total, state)
    // 返还仅作独立估值。四星按基础率与十抽兜底估计，物品均按武器或未满命重复计算。
    const p = rules[state.pool].four
    const fours = (total - result.fives) * p / (1 - (1 - p) ** 10)
    const refund = Math.floor((glitter % 5 + 2 * fours + 10 * result.fives) / 5)
    return { ...budget, refund, result }
  } catch {
    return { ...budget, result: null }
  }
}
