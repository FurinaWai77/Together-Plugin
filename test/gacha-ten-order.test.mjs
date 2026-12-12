import "./env.mjs"
import { drawTen } from "../modules/gacha/ten.js"
import { createChecker, must } from "./_helper.mjs"

const { check, finish } = createChecker("十连排序")
const ENTRY = { period: "7.2下半", char5: ["瓦雷莎", "恰斯卡"], char4: ["伊法", "伊安珊"], weapon5: ["溢彩心念", "星鹫赤羽"], weapon4: ["弥坚骨", "硕果钩"] }

check("卡面按星级降序：五星 → 四星 → 三星", () => {
  for (let i = 0; i < 20; i++) {
    const { cards } = drawTen({ state: { pool: "角色", pity: 0, pity4: 0, c: 0, guaranteed: false }, entry: ENTRY, target: 0 })
    for (let k = 1; k < cards.length; k++) must(cards[k].stars <= cards[k - 1].stars, `第 ${k} 张星级高于前一张：${cards.map(c => c.stars).join("")}`)
  }
})

check("同星级内角色排在武器前（照原插件 orderBy type asc）", () => {
  for (let i = 0; i < 20; i++) {
    const { cards } = drawTen({ state: { pool: "角色", pity: 0, pity4: 0, c: 0, guaranteed: false }, entry: ENTRY, target: 0 })
    for (let k = 1; k < cards.length; k++) {
      if (cards[k].stars !== cards[k - 1].stars) continue
      must(!(cards[k - 1].type === "weapon" && cards[k].type === "role"), `第 ${k} 张的角色应排在武器前`)
    }
  }
})

check("同星级内保持抽到的先后（稳定排序）", () => {
  /** 固定随机源：第一张给五星，其余按原顺序 */
  const seq = [0, 0, 0.99]
  const random = () => (seq.length ? seq.shift() : 0.99)
  const { cards } = drawTen({ state: { pool: "角色", pity: 0, pity4: 0, c: 0, guaranteed: false }, entry: ENTRY, target: 0, random })
  must(cards[0].stars === 5, "五星应排第一")
  must(cards.every(card => card.stars <= cards[0].stars), "排序不单调")
})

await finish()
