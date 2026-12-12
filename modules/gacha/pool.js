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
  /** 常驻五星角色 */
  role5: ["刻晴", "莫娜", "七七", "迪卢克", "琴", "提纳里", "迪希雅", "梦见月瑞希"],
  /** 常驻五星武器 */
  weapon5: ["阿莫斯之弓", "天空之翼", "天空之卷", "天空之脊", "天空之傲", "天空之刃", "四风原典", "和璞鸢", "狼的末路", "风鹰剑"],
  /** 常驻四星角色 */
  role4: [
    "香菱", "辛焱", "迪奥娜", "班尼特", "凝光", "北斗", "行秋", "重云", "雷泽", "诺艾尔",
    "砂糖", "菲谢尔", "芭芭拉", "罗莎莉亚", "烟绯", "早柚", "托马", "九条裟罗", "五郎", "云堇",
    "鹿野院平藏", "柯莱", "多莉", "坎蒂丝", "莱依拉", "珐露珊", "瑶瑶", "米卡", "卡维", "绮良良",
    "琳妮特", "菲米尼", "夏洛蒂", "夏沃蕾", "嘉明", "赛索斯", "卡齐娜", "欧洛伦", "蓝砚", "伊安珊",
  ],
  /** 常驻四星武器 */
  weapon4: [
    "弓藏", "祭礼弓", "绝弦", "西风猎弓", "昭心", "祭礼残章", "流浪乐章", "西风秘典", "西风长枪", "匣里灭辰",
    "雨裁", "祭礼大剑", "钟剑", "西风大剑", "匣里龙吟", "祭礼剑", "笛剑", "西风剑",
  ],
  /** 三星武器 */
  weapon3: [
    "弹弓", "神射手之誓", "鸦羽弓", "翡玉法球", "讨龙英杰谭", "魔导绪论", "黑缨枪", "以理服人",
    "沐浴龙血的剑", "铁影阔剑", "飞天御剑", "黎明神剑", "冷刃",
  ],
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
    const normalized = list
      .map(item => ({ item, from: parsePoolTime(item?.from), to: parsePoolTime(item?.to) }))
      .filter(row => Number.isFinite(row.from) && Number.isFinite(row.to))

    /**
     * 原插件没有当期池时会回落到最后一期（`poolArr.find(...) || poolArr.pop()`），
     * 这里照做：先找覆盖当前时间的，找不到就用最近结束的一期。
     */
    const covered = normalized.find(row => now >= row.from && now <= row.to)
    const fallback = [...normalized].sort((a, b) => a.to - b.to).at(-1)
    const entry = covered?.item ?? fallback?.item ?? null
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
