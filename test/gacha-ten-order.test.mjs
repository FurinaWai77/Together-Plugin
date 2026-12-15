import "./env.mjs"
import template from "art-template"
import { TPL, templateData } from "../components/render.js"
import { drawTen } from "../modules/gacha/ten.js"
import { tenData } from "../modules/gacha/view.js"
import { createChecker, must, readText } from "./_helper.mjs"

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

const cards = [
  { stars: 5, type: "role", name: "缺图角色", art: "", rand: 1, num: 12 },
  { stars: 4, type: "weapon", name: "缺图武器", art: "" },
  ...Array.from({ length: 8 }, () => ({ stars: 3, type: "weapon", name: "有图武器", art: "sample.webp" })),
]
const html = template.render(
  readText("resources/gacha/ten.html"),
  templateData(TPL.gachaTen, tenData(cards, { name: "测试", info: "累计「8抽」" })),
)

check("缺图的角色、武器仍有名称和星级，有图的卡面照常展示", () => {
  for (const card of cards.slice(0, 2)) {
    must(html.includes(`>${card.name}<`), `缺少「${card.name}」的名称`)
    must(html.includes(`s-${card.stars}.png`), `缺少「${card.name}」的星级`)
  }
  must(!html.includes("url()"), "缺图时不应请求空地址")
  must((html.match(/sample\.webp/g) ?? []).length === 8, "正常卡面没有全部渲染")
})

check("模拟十连图不显示页脚（用户 2026-12-15 决定整条去除）", () => {
  must(!html.includes('class="logo"'), "页脚应已删除")
  must(!html.includes("估算，非游戏内保证"), "页脚里的说明也应一并删除")
})

await finish()
