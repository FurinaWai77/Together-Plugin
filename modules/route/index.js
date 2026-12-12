/**
 * 路线模块的业务编排
 *
 * 这一层只做「取词条 → 出图 → 发图或回文本」：
 * 词条表在 `catalog.js`（唯一来源）、匹配规则在 `query.js`（纯函数）、
 * 文案在 `text.js`、图片数据在 `view.js`。`apps/route.js` 里每个 rule 只是转发到这里。
 *
 * **两种图，两条路**（设计文档 D7 与 §9）：
 *   - **词条路线图**是别人画好的静态图片，`segment.image` 直接发原图，
 *     省掉 puppeteer，也省掉 miao 资源依赖（`query()` 走这条）
 *   - **总览图与菜单图**是本插件自己画的索引页，走 `components/render.js` 的模板链
 *     （`menu()` 与 `showBoard()` 走这条，0.6.0 起五条总览命令全部改走它）
 */
import fs from "node:fs"
import path from "node:path"
import { ValidationError } from "../../components/base.js"
import { pluginRoot } from "../../components/constants.js"
import { log } from "../../components/logger.js"
import { TPL, renderOrFallback } from "../../components/render.js"
import { BOARDS } from "./catalog.js"
import { NEED_GROUP_TEXT } from "./constants.js"
import { search } from "./query.js"
import * as text from "./text.js"
import { boardData, menuData } from "./view.js"

/** 图片根目录：`resources/route/`（`catalog.js` 里的路径都相对它） */
const ROUTE_RES = path.join(pluginRoot, "resources", "route")

/**
 * 通用占位图
 *
 * 真图还没补上时顶在消息最前面，后面跟同源文本：群里至少能看到「这张图在做什么、
 * 图还没做」，而不是只剩一段裸文字。真图补进 `img/<分类>/<id>.jpg` 后自动生效，
 * 不需要改词条表 —— 判断依据是**文件在不在**，不是词条里写了什么。
 */
const PLACEHOLDER = "img/placeholder.png"

/**
 * 相对路径 → 图片消息段
 *
 * 用 `file://` + **正斜杠的原始绝对路径**，照 miao 的写法
 * （`plugins/miao-plugin/apps/profile/ProfileUtils.js:56`）。
 * 不能用 `pathToFileURL()`：它会把中文与空格百分号编码，框架的
 * `Bot.Buffer()` 只剥掉 `file://` 前缀、不做解码，结果是一个不存在的路径。
 */
function imageOf(rel) {
  const file = path.join(ROUTE_RES, String(rel).replace(/\//g, path.sep))
  if (!fs.existsSync(file)) return null
  const make = globalThis.segment?.image
  if (typeof make !== "function") return null
  return make(`file://${file.replace(/\\/g, "/")}`)
}

/** 一批相对路径 → 能发的图片段；一张都没有就返回空数组 */
const imagesOf = rels => (rels ?? []).map(imageOf).filter(Boolean)

/** 发送失败在 TRSS 里是返回 `{error:[...]}` 而不是抛错，得自己认 */
const sendFailed = res => Boolean(res && typeof res === "object" && !Array.isArray(res) && res.error)

/** 回一条消息，发不出去就记日志（路线模块没有「必须送达」的东西） */
async function reply(ctx, msg) {
  try {
    const res = await ctx.reply(msg)
    if (sendFailed(res)) throw new Error(String(res.error?.[0]?.message ?? res.error))
    return true
  } catch (err) {
    log("error", `[Compass][route] 发送失败：${String(err?.message ?? err)}`)
    return false
  }
}

/**
 * 有图发图、没图发「占位图 + 同源文本」
 *
 * **不重试**（与出图口径一致，设计文档 D7）：图发不出去就回同源文本，
 * 重试会让群里出现两张图。
 *
 * 三种情况分开：
 * - `rels` 为空 → **设计上就没有图**（`#锄地技巧收录整合` 只有文档链接），只回文本，不挂占位图
 * - `rels` 有值但文件都不在 → 图**还没做出来**，发「占位图 + 文本」一条消息
 * - 图发出去了但失败 → 退回占位 + 文本，别让这条消息彻底没了
 *
 * 占位图和文本合成**一条**消息发（`OneBotv11.js` 的 `makeMsg` 支持数组里混排图片段与文本段），
 * 这样群里既看得到「这张图待补」，也看得到分类、备注、别名这些正文信息。
 */
async function imagesOrText(ctx, rels, fallbackText) {
  if (!(rels ?? []).length) return reply(ctx, fallbackText)

  const images = imagesOf(rels)
  if (images.length) {
    const ok = await reply(ctx, images)
    if (ok) return true
    /** 真图发不出去：退回占位 + 文本，别让这条消息彻底没了 */
  }
  const placeholder = imageOf(PLACEHOLDER)
  return reply(ctx, placeholder ? [placeholder, fallbackText] : fallbackText)
}

/** 群号，私聊直接拒绝（与联机同口径：路线图是给群里发的） */
function needGroup(ctx) {
  const gid = ctx.groupId
  if (!gid) throw new ValidationError(NEED_GROUP_TEXT)
  return gid
}

/** 五条总览命令的文本回退 */
const BOARD_TEXT = {
  limits: () => text.limitsText(),
  mining: () => text.miningText(),
  gather: () => text.gatherText(),
  starter: () => text.starterText(),
  tips: () => text.tipsText(),
}

/**
 * `#上限与刷新` / `#锄地挖矿指令` / `#单人采集指令` / `#萌新锄地指南` / `#锄地技巧收录整合`
 *
 * 0.6.0 起**五条全部是 HTML 出图**（`resources/route/board.html`），
 * 正文（表格 / 词条胶囊 / 路线名解释 / 文档链接）全画在图上；
 * 模板挂了回 `BOARD_TEXT` 的同源文本，不重试。
 */
export async function showBoard(ctx, e, key) {
  needGroup(ctx)
  const board = BOARDS[key]
  if (!board) throw new ValidationError(`没有这张总览图：${key}`)
  const data = () => boardData(key, { groupName: groupNameOf(e) })
  return renderOrFallback(ctx, e, TPL.routeBoard, data, BOARD_TEXT[key]?.() ?? `【${board.title}】${board.desc}`)
}

/** 群名：与联机同口径（事件里取，取不到就是「本群」） */
const groupNameOf = e => String(e?.group_name ?? e?.group?.name ?? "").trim() || "本群"

/**
 * `#锄地指令`：菜单图（五条入口 + 九个分类）
 *
 * 这是路线模块里**唯一走 HTML 渲染**的命令：图是本插件画的索引页，
 * 不是别人画好的路线图，所以和帮助图一样用模板出图，模板挂了回 `menuText()`。
 *
 * 与 `showBoard()` 的区别只在这一点 —— 那边是静态 PNG，这边是渲染图。
 */
export async function menu(ctx, e) {
  needGroup(ctx)
  const data = () => menuData({ groupName: groupNameOf(e) })
  return renderOrFallback(ctx, e, TPL.route, data, text.menuText())
}

/** `#路线`：不带参数时的引导 */
export async function guide(ctx) {
  needGroup(ctx)
  return reply(ctx, text.emptyQueryText())
}

/**
 * `#路线 <词条>`
 *
 * 五级降级见 `query.js` 的头注释；这里只负责把每种结果翻成一条消息。
 * 「列表 / 全部 / 目录 / 词条」这类空泛词当没写词条处理，回引导语 ——
 * 拿它们去查只会得到一句「没找到」，而用户显然是想知道能查什么。
 */
export async function query(ctx, raw) {
  needGroup(ctx)
  const result = search(raw)

  if (result.status === "none") {
    if (result.reason === "empty" || CATALOG_WORDS.has(result.query)) return reply(ctx, text.emptyQueryText())
    return reply(ctx, text.notFoundText(raw))
  }

  if (result.status === "ambiguous") return reply(ctx, text.ambiguousText(result))

  const entry = result.entry
  return imagesOrText(ctx, entry.images, text.entryFallbackText(entry))
}

/** 词条总表的触发词：`#路线 列表` 这类写法直接给全表（省得先想查什么） */
export const CATALOG_WORDS = new Set(["列表", "全部", "目录", "词条"])
