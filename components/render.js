/**
 * 渲染底座：模板 → 图片消息段
 *
 * 走框架的 `runtime.render(plugin, tpl, data, cfg)`（TRSS 的入口，`lib/plugins/runtime.js`），
 * 它负责算 `pluResPath` / `tplFile` / `saveId` 并调 puppeteer。
 *
 * 两条铁律（设计文档 D7 / §9）：
 *   1. 只有真拿到图片才回图，拿不到一律回退同源文本，绝不「静默无响应」
 *   2. 渲染失败**不重试**——重试会让群里出现两张图
 *
 * **样式只有一条路（0.5.2 起）**：全部模板 link `resources/common/theme/` 下的
 * `base.css` + `components.css`（照抄 Meta-Plugin），不再 link miao 的 `common.css`。
 * 页面骨架固定为 `.page.page--elem > .page-inner > .card head-card / body-card / foot-card`，
 * 缩放走 `body{zoom:{{renderScale}}}`，详见 `docs/模块-出图与风格.md`。
 */
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { DEFAULT_ELEM, PLUGIN, PLUGIN_DIR, botRoot, pluginRoot, miaoResDir } from "./constants.js"
import { fontUrls, themeFontFaceCss } from "./font.js"
import { log } from "./logger.js"
import { pluginVersion, yunzaiName, yunzaiVersion } from "./version.js"

/**
 * 模板名（相对 resources/），与 resources/<dir>/<file>.html 一一对应
 *
 * 只列**本版本真的有模板**的：帮助图、联机列表图、路线菜单图与五条总览图。
 * `test/render-template.test.mjs` 会逐个编译这里列出的模板，加一条就得有一份能编译的 html。
 */
export const TPL = {
  help: "help/help",
  coop: "coop/board",
  /** 路线菜单：五条入口 + 词条分类（0.5.1 起，`#锄地指令` 用它） */
  route: "route/menu",
  /** 路线总览：五条总览命令共用一个模板，按 `group.kind` 分支（0.6.0 起） */
  routeBoard: "route/board",
  /** 抽卡：粉球四项折算（0.10.0 起） */
  gachaPink: "gacha/pink",
  /** 攒抽：四档 × 版本列表（0.10.0 起） */
  gachaSave: "gacha/save",
  /** 攒抽设置：摘要 + 明细 + 可修改指令 */
  gachaSettings: "gacha/settings",
  /** 抽卡概率：目标 + 五档门槛 + 平均 */
  gachaProbability: "gacha/probability",
  /** 模拟十连：两行五列卡面 */
  gachaTen: "gacha/ten",
}

/** 模板文件是否存在（测试与降级判断用，不触发渲染） */
export const tplFile = tpl => path.join(pluginRoot, "resources", `${tpl}.html`)
export const hasTpl = tpl => fs.existsSync(tplFile(tpl))

/**
 * 出图缩放（`zoom`），对齐 `#meta帮助`
 *
 * 主题版式（`resources/common/theme/base.css`）是 `width:fit-content; min-width:780px`，
 * Meta 用 `body{zoom:1.5}` 把它放大到 1170px 出图；本插件照抄同一档。
 *
 * **只有这一种缩放**（0.5.2 起）：四个模板全走 `zoom`，不再有 miao 页那套
 * `transform:scale()` + `TPL_SCALE` 分档。两者混用会叠加，见 `docs/模块-出图与风格.md`。
 */
export const RENDER_SCALE = 1.5

const toUrl = file => {
  try {
    return fs.statSync(file).isFile() ? pathToFileURL(file).href : ""
  } catch {
    return ""
  }
}

/**
 * 模板公共数据：样式表、字体、miao 资源路径、页脚
 *
 * 路径一律用 `file://` 绝对地址：框架的 `dealTpl()` 会把 `data.resPath` 覆盖成
 * `./resources/`（那是给 miao 老模板用的），所以这里**不能**用 `resPath` 这个名字。
 * 模板里引用本插件资源用 `pluginRes`，引用 miao 用 `miaoPath`。
 *
 * **UI 口径（0.5.2 起）**：全部模板 link `resources/common/theme/` 的
 * `base.css` + `components.css`（照抄 Meta-Plugin），页面骨架固定为
 * `.page.page--elem > .page-inner > .card head-card / body-card / foot-card`。
 * miao 提供字体和元素底图，**不再 link 它的样式表**。
 */
export const commonData = () => {
  const miaoDir = miaoResDir()
  const fonts = fontUrls()
  /**
   * 主题样式表：`resources/common/theme/` 下的 `base.css` + `components.css`，
   * 照抄 Meta-Plugin 的同名两份（2026-12-06 用户定：所有 UI 以 `#meta帮助` 为准）。
   */
  const themeBaseCss = toUrl(path.join(pluginRoot, "resources", "common", "theme", "base.css"))
  const themeComponentsCss = toUrl(path.join(pluginRoot, "resources", "common", "theme", "components.css"))
  const elemBg = toUrl(path.join(miaoDir, "common", "bg", `bg-${DEFAULT_ELEM}.webp`))

  return {
    pluginRes: `${pathToFileURL(pluginRoot).href}/resources/`,
    miaoPath: `${pathToFileURL(miaoDir).href}/`,
    miaoReady: Boolean(elemBg && fonts.fontBody && fonts.fontNumber),
    /** 两份主题样式表（所有模板都 link 它们） */
    themeBaseCss,
    themeComponentsCss,
    /** @font-face 声明串（族名 YS / Number，字体文件引用 miao，不复制） */
    themeFontFace: themeFontFaceCss(),
    /** 元素底：`--page-art` 的取值；取不到时 `none`（回落主题的柔和渐变） */
    themeArt: `--page-art: ${elemBg ? `url("${elemBg}")` : "none"};`,
    /** `body{zoom}`（照 `#meta帮助` 的 1.5，见 `RENDER_SCALE`） */
    renderScale: RENDER_SCALE,
    /** 整页元素底（§11.6.2）：联机与路线固定 hydro */
    elem: DEFAULT_ELEM,
    elemBg,
    version: pluginVersion,
    yunzaiName,
    yunzaiVersion,
    ...fonts,
  }
}

/**
 * 把渲染结果统一成「能直接 reply 的东西」
 *
 * 框架在不同入口下可能给：图片段对象、Buffer、base64 串、或 `true`（已自己发出）。
 */
const asImage = img => {
  if (!img) return null
  if (typeof img === "object" && !Buffer.isBuffer(img)) return img
  const make = globalThis.segment?.image
  if (typeof make !== "function") return null
  if (Buffer.isBuffer(img)) return make(img)
  const s = String(img).trim()
  if (/^(base64:\/\/|data:image\/)/.test(s)) return make(s)
  if (s.length > 256 && !/[/\\]/.test(s)) return make(`base64://${s}`)
  return make(s)
}

/**
 * 模板最终数据：业务数据 + 公共数据
 *
 * 框架注入的 miao 数据（`_miao_path` / `_res_path` / `copyright` / `elemLayout`）我们不用，
 * 模板要什么全由 `commonData()` 给全；`sys` 只剩框架可能用到的空壳（缩放走 `renderScale`）。
 *
 * 测试与真机走同一个函数，避免「测试里能渲染、真机上少个字段」。
 */
export const templateData = (tpl, data = {}) => ({
  ...commonData(),
  ...data,
  sys: { ...(data?.sys ?? {}) },
})

/**
 * 调框架渲染
 *
 * `e.runtime.render` 是 TRSS 的正常入口，但**它按插件目录名找模板**：
 * 目录被改名 / 名字与代码里的身份不一致时，会拿不到模板，表现为「所有 HTML 图都不出来」。
 *
 * 因此这里走两级：
 *   1. 先走 `e.runtime.render(PLUGIN_DIR, ...)`（正常路径，带框架的缓存与 saveId）
 *   2. 任何失败都退回 `renderDirect()` —— 它用**绝对路径**（`pluginRoot`）直接调框架 puppeteer，
 *      完全不经过「插件名 → 目录」这一步。cron 用的就是这条链路。
 *
 * `retType: "base64"` 让框架**不要自己发**，由调用方把图和文案合成一条消息。
 */
export async function renderImage(ctx, e, tpl, data = {}) {
  if (!hasTpl(tpl)) {
    log("error", `[Compass][render] 模板不存在：${tpl}`)
    return null
  }

  const render = e?.runtime?.render?.bind(e.runtime)
  if (typeof render === "function") {
    try {
      /**
       * 第一个参数是**框架要去找的目录名**（`plugins/<名字>/resources/...`），
       * 所以必须用 `PLUGIN_DIR`，不能用插件身份名。
       */
      const img = await render(PLUGIN_DIR, tpl, templateData(tpl, data), { e, retType: "base64" })
      if (img === true) return true
      if (img) return asImage(img)
      log("warn", `[Compass][render] 框架渲染没有返回图（${tpl}），改用直连 puppeteer`)
    } catch (err) {
      log("warn", `[Compass][render] 框架渲染失败（${tpl}），改用直连 puppeteer：${String(err?.message ?? err)}`)
    }
  }

  /** 兜底：绝对路径直连，与 cron 同一条链路，不经过框架的插件名解析 */
  try {
    const img = await renderDirect(tpl, data)
    if (!img || img === true) return img
    return asImage(img)
  } catch (err) {
    log("error", `[Compass][render] 直连渲染也失败（${tpl}）：${String(err?.message ?? err)}`)
    return null
  }
}

/**
 * 不走 `e.runtime` 的渲染（cron 用）
 *
 * 定时任务里拿不到 `e`（框架 `startTask` 只调 `fnc()`），但 `Runtime.render`
 * 本身**不依赖 `this.e`**，所以有两条路：
 *   1. `new Runtime({})` —— 会连带触发 `initUser()`，没必要
 *   2. 直接调框架的 puppeteer —— 只要求 `process.cwd()` 是 bot 根
 *      （`renderers/puppeteer/lib/puppeteer.js` 用 `page.goto(file://${_path}${savePath})`）
 *
 * 这里选 2：依赖面最小，且与 `e.runtime.render` 走的是同一条截图链。
 *
 * @returns {Promise<object|null>} 图片消息段；失败返回 null（调用方据此决定要不要记 `sent`）
 */
export async function renderDirect(tpl, data = {}) {
  if (!hasTpl(tpl)) {
    log("error", `[Compass][render] 模板不存在：${tpl}`)
    return null
  }

  const entry = path.join(botRoot(), "lib", "puppeteer", "puppeteer.js")
  let puppeteer
  try {
    puppeteer = (await import(pathToFileURL(entry).href)).default
  } catch (err) {
    log("error", `[Compass][render] 拿不到框架的 puppeteer：${String(err?.message ?? err)}`)
    return null
  }
  if (typeof puppeteer?.screenshot !== "function") {
    log("error", "[Compass][render] 框架 puppeteer 没有 screenshot 方法")
    return null
  }

  try {
    const full = templateData(tpl, {
      ...data,
      /** 框架的 `dealTpl()` 靠这个找模板文件，相对 bot 根 */
      tplFile: `./plugins/${PLUGIN_DIR}/resources/${tpl}.html`,
      saveId: data.saveId ?? `${tplKey(tpl)}-${Date.now()}`,
    })
    const img = await puppeteer.screenshot(`${PLUGIN}/${tpl}`, full)
    return img || null
  } catch (err) {
    log("error", `[Compass][render] 直接渲染失败（${tpl}）：${String(err?.message ?? err)}`)
    return null
  }
}

/** 发送失败在 TRSS 里是返回 `{error:[...]}` 而不是抛错，得自己认 */
const sendFailed = res =>
  Boolean(res && typeof res === "object" && !Array.isArray(res) && res.error)

async function send(ctx, msg, via) {
  const res = await (via ? via(msg) : ctx.reply(msg))
  if (sendFailed(res)) throw new Error(String(res.error?.[0]?.message ?? res.error))
  return res
}

/**
 * 出图或回退文本
 *
 * @param ctx 插件实例（`this`）
 * @param e 事件
 * @param tpl 模板名
 * @param makeData 返回模板数据的函数（渲染前才调，省得白算）
 * @param text 同源文本回退（**必填**：图挂了也得把信息发出去）
 * @returns {boolean} 是否发的是图（调用方据此决定 reply 后 return true/false）
 */
export async function renderOrFallback(ctx, e, tpl, makeData, text, { via = null } = {}) {
  let img = null
  try {
    img = await renderImage(ctx, e, tpl, makeData?.() ?? {})
  } catch (err) {
    log("error", `[Compass][render] 出图失败（${tpl}），改用文本：${String(err?.message ?? err)}`)
  }
  if (img && img !== true) {
    try {
      await send(ctx, [img], via)
      return true
    } catch (err) {
      log("error", `[Compass][render] 图片发送失败（${tpl}），改用文本：${String(err?.message ?? err)}`)
    }
  }
  if (img === true) return true
  try {
    await send(ctx, text, via)
  } catch (err) {
    log("error", `[Compass][render] 文本兜底也发不出去（${tpl}）：${String(err?.message ?? err)}`)
  }
  return false
}

/** 仅发送图片。返回值用于确认是否扣次，命令被接管后仍应向框架返回 true。 */
export async function renderImageOnly(ctx, e, tpl, makeData) {
  try {
    const img = await renderImage(ctx, e, tpl, makeData())
    if (img && img !== true && await send(ctx, [img])) return true
  } catch (err) {
    log("error", "[Compass][render] 图片发送失败", err)
  }
  try {
    await send(ctx, "图片没发出来，请稍后再试。")
  } catch (err) {
    log("error", "[Compass][render] 失败提示未送达", err)
  }
  return false
}
