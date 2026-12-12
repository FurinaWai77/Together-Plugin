/**
 * 十连的卡池数据（读 miao 的 `resources/meta-gs/info/pool.js`）
 *
 * 只做三件事：读当期池、选第 N 个 UP、给出卡面地址。
 * miao 不在场或当期池缺失时返回 null —— 调用方暂停模拟，**不借旧池推进新档**
 * （设计文档 §五.2）。
 */
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { botRoot } from "../../components/constants.js"
import { log } from "../../components/logger.js"
import { parsePoolTime } from "./calendar.js"

/** miao 的 meta-gs 根 */
export const metaDir = () => path.join(botRoot(), "plugins", "miao-plugin", "resources", "meta-gs")

/** 卡池文件 */
export const poolFile = () => path.join(metaDir(), "info", "pool.js")

/**
 * 常驻五★与三星名单
 *
 * 卡池文件里只有当期 UP，歪出来的常驻与三星需要自己维护一份；
 * 版本更新时改这里（设计文档 §五.2）。
 */
export const STANDARD = {
  char5: ["迪卢克", "琴", "莫娜", "七七", "刻晴", "提纳里", "迪希雅"],
  weapon5: ["天空之刃", "天空之傲", "天空之卷", "天空之翼", "天空之脊", "阿莫斯之弓", "四风原典", "狼的末路"],
  weapon3: ["冷刃", "黎明神剑", "旅行剑", "暗铁剑", "飞天御剑", "沐浴龙血的剑", "以理服人", "铁影阔剑", "白铁大剑", "鸦羽弓", "神射手之誓", "弹弓", "信使", "魔导绪论", "讨龙英杰谭", "翡玉法球", "甲级宝珏", "黑缨枪", "白缨枪", "钟剑"],
}

/** 卡面目录（角色 / 武器各一套） */
export const artDir = kind => path.join(metaDir(), kind === "角色" ? "character" : "weapon")

/** 找一张卡面；找不到返回空串（模板用星级与名称占位） */
export function artOf(name, kind) {
  if (!name) return ""
  const dir = artDir(kind)
  try {
    if (kind === "角色") {
      const file = path.join(dir, name, "imgs", "gacha.webp")
      return fs.existsSync(file) ? pathToFileURL(file).href : ""
    }
    for (const type of fs.readdirSync(dir)) {
      const file = path.join(dir, type, name, "gacha.webp")
      if (fs.existsSync(file)) return pathToFileURL(file).href
    }
  } catch {
    /** 目录不存在就退到占位 */
  }
  return ""
}

/**
 * 读当期卡池
 *
 * @param {{loader?: () => Promise<any[]>}} [opts]
 * @returns {Promise<{period: string, char5: string[], char4: string[], weapon5: string[], weapon4: string[]}|null>}
 */
export async function currentPool(opts = {}) {
  const loader =
    opts.loader ??
    (async () => {
      const mod = await import(pathToFileURL(poolFile()).href)
      return mod?.poolDetail ?? []
    })

  try {
    const list = await loader()
    if (!Array.isArray(list) || !list.length) return null
    const now = opts.now ?? Date.now()
    const entry =
      list.find(item => {
        const from = parsePoolTime(item?.from)
        const to = parsePoolTime(item?.to)
        return Number.isFinite(from) && Number.isFinite(to) && now >= from && now <= to
      }) ?? null
    if (!entry) return null

    const char5 = Array.isArray(entry.char5) ? entry.char5.filter(Boolean) : []
    const weapon5 = Array.isArray(entry.weapon5) ? entry.weapon5.filter(Boolean) : []
    if (!char5.length || !weapon5.length) return null

    return {
      period: `${entry.version ?? ""}${entry.half ?? ""}`,
      char5,
      char4: Array.isArray(entry.char4) ? entry.char4.filter(Boolean) : [],
      weapon5,
      weapon4: Array.isArray(entry.weapon4) ? entry.weapon4.filter(Boolean) : [],
    }
  } catch (err) {
    log("warn", `[Together][gacha] 读不到当期卡池：${String(err?.message ?? err)}`)
    return null
  }
}
/** 元素 → 图标名（素材里的文件名） */
const ELEMENT_ICON = { pyro: "火", hydro: "水", anemo: "风", electro: "雷", dendro: "草", cryo: "冰", geo: "岩" }

/** 武器类型 → 图标名 */
const WEAPON_ICON = { sword: "单手剑", claymore: "大剑", polearm: "枪", bow: "弓", catalyst: "法器" }

const roleCache = new Map()
const weaponCache = new Map()

/** 角色资料：元素图标 + 卡面（读 miao 的 `character/<名>/data.json`） */
export function roleInfo(name) {
  if (!name) return { elementIcon: "", art: "" }
  if (roleCache.has(name)) return roleCache.get(name)
  let info = { elementIcon: "", art: "" }
  try {
    const dir = path.join(artDir("角色"), name)
    const data = JSON.parse(fs.readFileSync(path.join(dir, "data.json"), "utf8"))
    info = {
      elementIcon: ELEMENT_ICON[data?.elem] ?? "",
      art: artOf(name, "角色"),
    }
  } catch {
    /** 缺资料就只给占位 */
  }
  roleCache.set(name, info)
  return info
}

/** 武器资料：类型图标 + 卡面（`weapon/<类型>/<名>/data.json`） */
export function weaponInfo(name) {
  if (!name) return { typeIcon: "", art: "" }
  if (weaponCache.has(name)) return weaponCache.get(name)
  let info = { typeIcon: "", art: "" }
  try {
    const root = artDir("武器")
    for (const type of fs.readdirSync(root)) {
      const dir = path.join(root, type, name)
      if (!fs.existsSync(dir)) continue
      info = { typeIcon: WEAPON_ICON[type] ?? "", art: artOf(name, "武器") }
      break
    }
  } catch {
    /** 缺目录就只给占位 */
  }
  weaponCache.set(name, info)
  return info
}
