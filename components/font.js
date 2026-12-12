/** 字体：只引用 miao 的字体文件，不复制（缺 miao 时给空串，模板退回系统字体） */
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { miaoResDir } from "./constants.js"

export const FONT_DIR = path.join(miaoResDir(), "common", "font")

/** 三族字体：正文 / 数字 / 标题（对应 miao 的 @font-face 声明） */
export const FONTS = {
  body: "HYWH-65W.woff",
  number: "tttgbnumber.woff",
  display: "NZBZ.woff",
}

const toUrl = file => {
  try {
    return fs.statSync(file).isFile() ? pathToFileURL(file).href : ""
  } catch {
    return ""
  }
}

/** 单个字体路径（不存在给空串，模板据此不写 @font-face） */
export const fontUrl = key => toUrl(path.join(FONT_DIR, FONTS[key] ?? ""))

/** 模板一次拿齐三个字体变量 */
export const fontUrls = () => ({
  fontBody: fontUrl("body"),
  fontNumber: fontUrl("number"),
  fontDisplay: fontUrl("display"),
})

/**
 * `@font-face` 声明串（miao 不在场时为空串）
 *
 * miao 在场时**不必**自己声明：模板 link 的是 miao 的 `common.css`，里面三族都声明好了。
 * 这个函数只服务于「miao 的 common.css 在、字体文件也在，但想让页面用我们自己的字体族名」的场景，
 * 以及本插件的 base.css 兜底。默认返回空串。
 */
export const fontFaceCss = () => {
  const urls = fontUrls()
  const rules = [
    ["Compass-Number", urls.fontNumber],
    ["Compass-Display", urls.fontDisplay],
    ["Compass-Body", urls.fontBody],
  ]
  return rules
    .filter(([, url]) => url)
    .map(([family, url]) => `@font-face{font-family:"${family}";src:url("${url}") format("woff");font-display:swap;}`)
    .join("\n")
}

/**
 * 主题页面的 `@font-face` 声明串 —— 族名就叫 **YS / Number**
 *
 * 为什么族名跟 miao 一模一样：`resources/common/theme/base.css` 是从 Meta-Plugin
 * 逐字照抄的，它的 `body` 字体栈写死了 `'Number', 'YS', '汉仪文黑-65W', …`。
 * 改了族名就得改那条规则，等于破坏「逐字照抄」；照抄族名、在这里把字体文件指过去，
 * 才是唯一适配点该有的形状。
 *
 * 与 Meta 的差异（唯一适配点）：Meta 在自己的 `base.css` 里用相对路径 `./font/` 引用
 * 随包分发的字体（2MB），本插件**不复制字体**，只引用 miao 的 `resources/common/font/`。
 * 因此声明不能写进静态 `.css`（框架不渲染 .css，拿不到绝对路径），改由模板内联注入。
 *
 * miao 不在场时返回空串：页面退回系统字体，版式不塌。
 */
export const themeFontFaceCss = () => {
  const urls = fontUrls()
  const rules = [
    ["YS", urls.fontBody],
    ["Number", urls.fontNumber],
  ]
  return rules
    .filter(([, url]) => url)
    .map(([family, url]) => `@font-face{font-family:'${family}';src:url("${url}") format('woff');font-display:swap;}`)
    .join("\n")
}

/** miao 是否可用：任何一张底图能读到就算在 */
export const miaoAvailable = () => Boolean(toUrl(path.join(miaoResDir(), "common", "cont", "card-bg.png")))
