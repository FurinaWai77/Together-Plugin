/**
 * 渲染模板：模板文件、模板语法、视觉基线
 *
 * 不跑 puppeteer（套件里没有浏览器，也不该为了测模板去起一个）：
 * 用框架同一套 art-template 把模板**编译并渲染一遍**，再把渲染出的 HTML 当文本断言。
 * 这样能抓到「模板写错 / 变量名对不上 / 注释语法用了 4.x 不认的写法」，
 * 抓不到的是真实排版 —— 那属于真机验收。
 */
import "./env.mjs"
import fs from "node:fs"
import path from "node:path"
import template from "art-template"
import { TPL, commonData, hasTpl, templateData, tplFile } from "../components/render.js"
import { COMMANDS } from "../components/constants.js"
import { boardData } from "../modules/coop/view.js"
import { menuData, boardData as routeBoardData } from "../modules/route/view.js"
import { pinkData, saveData, settingsData, tenData } from "../modules/gacha/view.js"
import { parseProbabilityMessage, probabilityBoard } from "../modules/gacha/probability.js"
import { saveTable } from "../modules/gacha/income.js"
import { defaultGacha } from "../modules/gacha/store.js"
import { coopHelpData, coopHelpText, gachaHelpData, gachaHelpText, helpData, helpText } from "../resources/help/help-cfg.js"
import { createChecker, must, pluginRoot, readText } from "./_helper.mjs"

const { check, finish } = createChecker("渲染模板")

/** 联机列表图的样例数据：两队（一立即、一预约），两人 */
const BOARD_SAMPLE = {
  schema: 1,
  group: "100000001",
  nextId: 3,
  teams: [
    {
      id: 1,
      goal: "周本·雷电",
      kind: "now",
      startAt: 1_800_000_000_000,
      createdAt: 1_800_000_000_000,
      expireAt: 1_800_007_200_000,
      status: "recruiting",
      owner: "200000002",
      capacity: 4,
      members: [{ qq: "200000002", at: 1_800_000_000_000 }],
    },
    {
      id: 2,
      goal: "深渊 12 层",
      kind: "scheduled",
      startAt: 1_800_003_600_000,
      createdAt: 1_800_000_000_000,
      expireAt: 1_800_010_800_000,
      status: "full",
      owner: "200000003",
      capacity: 2,
      members: [{ qq: "200000003", at: 1_800_000_000_000 }, { qq: "200000004", at: 1_800_000_100_000 }],
    },
  ],
  recent: [],
  stats: {},
}

const BOARD_BINDINGS = {
  "200000002": { nickname: "旅行者", uidText: "100000001", nameText: "荧" },
  "200000003": { nickname: "派蒙", uidText: "未绑定", nameText: "" },
  "200000004": { nickname: "应急食品", uidText: "100000002", nameText: "" },
}


/** 模板 → 数据（新增模板时这里也要加一行，否则下面的遍历会漏掉它） */
const DATA = {
  "help/help": () => helpData(),
  "coop/board": () => boardData(BOARD_SAMPLE, { groupName: "测试群", bindings: BOARD_BINDINGS, now: 1_800_000_000_000 }),

  "route/menu": () => menuData({ groupName: "测试群" }),
  "route/board": () => routeBoardData("limits", { groupName: "测试群" }),
  "gacha/pink": () => pinkData({ 粉球: 30, 原石: 12000, 结晶: 0, 星辉: 40, updatedAt: 1_800_000_000_000 }),
  "gacha/save": () =>
    saveData(
      saveTable({ currentVersion: "7.3", remainingDays: 26, save: defaultGacha().save }),
      "7.3",
    ),
  "gacha/settings": () => settingsData(defaultGacha().save, { version: "7.3", days: 26 }),
  "gacha/probability": () => probabilityBoard(parseProbabilityMessage("#抽卡概率 180 2命")),
  "gacha/ten": () =>
    tenData(
      Array.from({ length: 10 }, (_, i) => ({ stars: i === 0 ? 5 : 3, name: `测试${i}` })),
      { five: 1, four: 0, fiveNames: ["测试0"] },
      { remaining: 4, pool: "角色" },
    ),
}

/**
 * art-template 默认转义 `< > & " '`，所以「命令串 `#组队结束 <编号>` 有没有出现在图里」
 * 不能直接 `includes` —— 得先把渲染结果里的数字实体还原回字符再比。
 */
const unescapeHtml = html =>
  String(html).replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))

/** 十连页照搬原版 1286×670 画布，不套主题版式（设计文档 §五） */
const NO_THEME = new Set(["gacha/ten"])

/** 渲染一个模板并还原实体（断言正文内容时用） */
const renderText = tpl => unescapeHtml(template.render(fs.readFileSync(tplFile(tpl), "utf8"), templateData(tpl, DATA[tpl]())))

check("TPL 里列出的模板文件都存在", () => {
  const missing = Object.values(TPL).filter(tpl => !hasTpl(tpl))
  must(missing.length === 0, `缺模板文件：${missing.join("、")}`)
})

check("每个模板都有对应的数据构造（不然渲染出来是空的）", () => {
  const missing = Object.values(TPL).filter(tpl => typeof DATA[tpl] !== "function")
  must(missing.length === 0, `缺数据构造：${missing.join("、")}`)
})

check("模板里没有 art-template 4.x 不认的注释语法 {{* … *}}", () => {
  const bad = Object.values(TPL).filter(tpl => readText(`resources/${tpl}.html`).includes("{{*"))
  must(bad.length === 0, `这些模板用了不支持的注释语法：${bad.join("、")}`)
})

check("模板都走主题版式（.page.page--elem > .page-inner > .card，缩放交给 zoom）", () => {
  /**
   * 0.5.2 起**全部五个模板**统一到 `resources/common/theme/` 这套样式（照抄 Meta-Plugin），
   * 不再有 miao 的 `.container.elem-bg` + `{{sys.scale}}` 那条老路。
   */
  for (const tpl of Object.values(TPL)) {
    if (NO_THEME.has(tpl)) continue
    const html = readText(`resources/${tpl}.html`)
    must(/<body class="page--elem" style="zoom:\{\{renderScale\}\}">/.test(html), `${tpl} 的 body 应为 <body class="page--elem" style="zoom:{{renderScale}}">`)
    must(html.includes('class="page page--elem"'), `${tpl} 缺少主题的 .page.page--elem`)
    must(html.includes('class="page-inner"'), `${tpl} 缺少主题的 .page-inner`)
    must(!/\{\{sys\.scale\}\}/.test(html), `${tpl} 不该再用 {{sys.scale}}（缩放统一走 zoom）`)
    must(!/transform:\s*scale\(/.test(html), `${tpl} 不该再写 transform:scale（zoom 已经参与布局）`)
    must(!html.includes('class="container elem-bg"'), `${tpl} 不该再套 miao 的 .container.elem-bg`)
  }
})

check("模板 link 的是 theme/ 下的两份主题样式表", () => {
  const common = commonData()
  for (const css of [common.themeBaseCss, common.themeComponentsCss]) {
    must(typeof css === "string" && css.startsWith("file://"), `主题样式表应为 file:// 地址，实际 ${css}`)
    must(fs.existsSync(new URL(css)), `主题样式表不存在：${css}`)
  }
  must(common.themeBaseCss.endsWith("/common/theme/base.css"), `themeBaseCss 应指向 theme/base.css，实际 ${common.themeBaseCss}`)
  must(common.themeComponentsCss.endsWith("/common/theme/components.css"), `themeComponentsCss 应指向 theme/components.css，实际 ${common.themeComponentsCss}`)
  for (const tpl of Object.values(TPL)) {
    if (NO_THEME.has(tpl)) continue
    const html = readText(`resources/${tpl}.html`)
    must(html.includes('href="{{themeBaseCss}}"'), `${tpl} 应 link themeBaseCss`)
    must(html.includes('href="{{themeComponentsCss}}"'), `${tpl} 应 link themeComponentsCss`)
    must(!html.includes('href="{{cssHref}}"'), `${tpl} 不该再 link miao 的 common.css`)
  }
  /** 字体与元素底由公共数据注入，模板里只留占位 */
  for (const tpl of Object.values(TPL)) {
    if (NO_THEME.has(tpl)) continue
    const html = readText(`resources/${tpl}.html`)
    must(html.includes("{{@themeFontFace}}"), `${tpl} 应注入 themeFontFace`)
    must(html.includes("{{@themeArt}}"), `${tpl} 应注入 themeArt`)
  }
})

check("十连页给根节点 #container（框架据它截图，按 body 会带出下方留白）", () => {
  const html = readText(`resources/${TPL.gachaTen}.html`)
  must(html.includes('class="container" id="container"'), "十连页根节点应为 .container#container")
  /** clipPath 的 svg 必须是绝对定位，否则行内盒会撑出一条约 15px 的白边 */
  const css = readText("resources/gacha/ten.css")
  must(/svg \{[^}]*position:\s*absolute/.test(css), "ten.css 里的 svg 应绝对定位")
})

check("模板用的是主题的卡片结构（head-card / body-card / foot-card）", () => {
  for (const tpl of Object.values(TPL)) {
    if (NO_THEME.has(tpl)) continue
    const html = readText(`resources/${tpl}.html`)
    for (const cls of ["card head-card", "card body-card", "card foot-card", "header", "game-name", "copyright"]) {
      must(new RegExp(`class="${cls}"`).test(html) || new RegExp(`class="[^"]*\\b${cls.split(" ").pop()}\\b`).test(html), `${tpl} 缺少主题类名 ${cls}`)
    }
    must(html.includes("罗盘"), `${tpl} 的 .game-name 应写插件名`)
  }
  must(!readText(`resources/${TPL.help}.html`).includes("help-desc"), "帮助页不该再有 .help-desc（0.5.0 起只留命令名）")})

check("框架收到的插件名是实际目录名（目录未改名也能出图）", async () => {
  /**
   * 0.11.0 的事故：代码里插件身份叫 Compass-Plugin，机器上目录还叫 Together-Plugin，
   * `e.runtime.render(PLUGIN, ...)` 会让框架去找不存在的目录，所有 HTML 图一起失效。
   * 这里用一个记录参数的桩钉住「第一个参数必须是 PLUGIN_DIR」。
   */
  const { renderOrFallback, TPL } = await import("../components/render.js")
  const { PLUGIN_DIR } = await import("../components/constants.js")

  let seen = null
  const ctx = {
    reply: async () => ({}),
    e: {
      runtime: {
        render: async (plugin, tpl, data) => {
          seen = { plugin, tpl }
          return "base64-image"
        },
      },
    },
  }
  await renderOrFallback(ctx, ctx.e, TPL.help, helpData, () => "text")
  must(seen?.plugin === PLUGIN_DIR, `框架收到的插件名应为 ${PLUGIN_DIR}，实际 ${seen?.plugin}`)
})

check("模板能编译并渲染出 HTML", () => {
  for (const tpl of Object.values(TPL)) {
    const file = tplFile(tpl)
    const html = template.render(fs.readFileSync(file, "utf8"), templateData(tpl, DATA[tpl]()))
    must(html.length > 500, `${tpl} 渲染结果过短（${html.length} 字节），八成没插值成功`)
    must(!/\{\{[^}]*\}\}/.test(html), `${tpl} 渲染后仍有未替换的 {{…}} 占位符`)
    must(html.includes("<!DOCTYPE html>"), `${tpl} 渲染结果不像完整 HTML`)
  }
})

check("帮助图渲染结果里有每条 ready 命令与页脚", () => {
  const html = renderText(TPL.help)
  const data = helpData()
  const all = data.helpGroup.flatMap(g => g.list)
  must(all.length > 0, "帮助数据里一条命令都没有")
  for (const item of all) must(html.includes(item.title), `帮助图里没有命令 ${item.title}`)
  must(html.includes("Created By"), "帮助图缺少页脚")
  must(html.includes("罗盘"), "页脚里应出现插件名")
})

check("帮助页照 #meta帮助 的版式：分组条 + 三列网格 + 命令名与说明两行", () => {
  /**
   * 2026-12-06 用户定「完全使用 #meta帮助 的代码样式」：类名、结构、取值都照抄。
   * 这里只钉住结构（类名还在、每条都是「命令 + 说明」两行），具体像素由渲染图自审。
   */
  const html = readText(`resources/${TPL.help}.html`)
  for (const cls of ["help-group", "help-grid", "help-entry", "entry-cmd", "entry-desc"]) {
    must(html.includes(`.${cls}`), `帮助页样式里缺少 .${cls}（照抄 #meta帮助 的结构）`)
  }
  const data = helpData()
  for (const g of data.helpGroup) {
    for (const item of g.list) {
      must(Boolean(item.desc), `「${item.title}」缺少说明文字（HELP_DESC 里补一行）`)
      must(!/[。；]$/.test(item.desc), `「${item.title}」的说明不该以句号/分号结尾（照 Meta 的口径）`)
    }
  }
})

check("帮助图只列本版本已实现的命令（不许宣传还没做的）", () => {
  const data = helpData()
  const titles = data.helpGroup.flatMap(g => g.list).map(i => i.title)
  /** 0.4.0 起全部命令都已实现，没有待开放的 */
  const pending = []
  const leaked = pending.filter(t => titles.includes(t))
  must(leaked.length === 0, `帮助图里混进了未实现的命令：${leaked.join("、")}`)
  /** 反过来：已经实现的命令必须在帮助图里 */
  /** 总帮助只放模块入口；具体命令在各自的子帮助页 */
  must(titles.includes("#联机帮助"), "联机模块入口应在帮助图里")
  must(titles.includes("#锄地指令"), "路线已实现，帮助图里应该有它")

  const coopTitles = coopHelpData().helpGroup.flatMap(g => g.list).map(i => i.title)
  must(coopTitles.includes("#组队 [目标] [时间]"), "联机子帮助里应该有组队命令")
  const gachaTitles = gachaHelpData().helpGroup.flatMap(g => g.list).map(i => i.title)
  must(gachaTitles.includes("#粉球 20 原石 15000"), "抽卡子帮助里应该有粉球命令")
  must(!gachaTitles.includes("#抽卡帮助"), "抽卡子帮助不该列自己")
})

check("联机列表图渲染出队伍、成员与页脚", () => {
  const tpl = TPL.coop
  must(hasTpl(tpl), `${tpl} 模板不存在`)
  const html = renderText(tpl)
  for (const team of DATA[tpl]().teams) {
    must(html.includes(team.goal), `列表图里没有队伍 ${team.goal}`)
    for (const member of team.members) must(html.includes(member.nickname), `列表图里没有成员 ${member.nickname}`)
  }
  must(html.includes("Created By"), "列表图缺少页脚")
  must(!/\{\{[^}]*\}\}/.test(html), "列表图渲染后仍有未替换的 {{…}} 占位符")
})

check("联机列表图空群时给引导语而不是空白", () => {
  const empty = boardData({ schema: 1, group: "1", nextId: 1, teams: [], recent: [], stats: {} }, { groupName: "空群" })
  must(empty.empty === true, "空群应标记 empty")
  const html = unescapeHtml(
    template.render(fs.readFileSync(tplFile(TPL.coop), "utf8"), templateData(TPL.coop, empty)),
  )
  must(html.includes(empty.emptyTip), "空群列表图里没有引导语")
  /** 判 body 里的队伍卡（CSS 里也有 `.team` 选择器，不能拿类名直接判） */
  must(!html.includes('class="cont team"'), "空群不该渲染出队伍块")
})

check("路线菜单图渲染出五条入口、九个分类与词条总数", () => {
  const tpl = TPL.route
  must(hasTpl(tpl), `${tpl} 模板不存在`)
  const html = renderText(tpl)
  const data = DATA[tpl]()
  for (const entry of data.entries) {
    must(html.includes(entry.cmd), `菜单图里没有命令 ${entry.cmd}`)
    must(html.includes(entry.desc), `菜单图里没有说明 ${entry.desc.slice(0, 12)}`)
  }
  for (const category of data.categories) {
    must(html.includes(category.title), `菜单图里没有分类 ${category.title}`)
    must(html.includes(String(category.count)), `菜单图里没有分类 ${category.title} 的条数`)
  }
  must(html.includes("Created By"), "菜单图缺少页脚")
})

check("路线总览图（board.html）五种版式都能渲染出来", () => {
  const tpl = TPL.routeBoard
  must(hasTpl(tpl), `${tpl} 模板不存在`)
  const source = fs.readFileSync(tplFile(tpl), "utf8")

  /** 五条总览各渲染一遍，断言各自正文都落在图上 */
  const cases = [
    ["limits", ["每日获取上限", "肉类明细", "背包上限", "刷新时间", "萤火虫刷法", "400 只", "99999", "46 小时", "抓鱼无上限"]],
    ["mining", ["摩拉路线", "普通怪物", "精英怪物", "丘丘人", "兽肉", "富矿", "上限指令", "入门推荐"]],
    ["gather", ["12 小时刷新", "每日 0 点刷新", "46 小时刷新 · 特产", "霓裳花", "莲子禽蛋羹", "输入特产名称", "单人采集无每日上限"]],
    ["starter", ["摩拉路线名", "矿物路线名", "详细文档", "-6", "速矿", "https://"]],
    ["tips", ["文档", "https://", "内容整理中"]],
  ]
  for (const [key, expect] of cases) {
    const html = unescapeHtml(template.render(source, templateData(tpl, routeBoardData(key, { groupName: "测试群" }))))
    for (const piece of expect) must(html.includes(piece), `${key} 图里没有「${piece}」`)
    must(!/\{\{[^}]*\}\}/.test(html), `${key} 渲染后仍有未替换的 {{…}} 占位符`)
    must(html.includes("Created By"), `${key} 图缺少页脚`)
  }

  /** 胶囊只写标题：别名与备注不该漏到图上（用户 2026-12-06 定） */
  const miningHtml = unescapeHtml(template.render(source, templateData(tpl, routeBoardData("mining", {}))))
  must(!miningHtml.includes("也叫："), "胶囊不该带别名")
})

check("路线总览图按 group.kind 分支，五种版式各有对应结构", () => {
  const source = fs.readFileSync(tplFile(TPL.routeBoard), "utf8")
  for (const kind of ["chips", "stats", "rows", "list", "links"]) {
    must(source.includes(`group.kind === '${kind}'`), `board.html 缺少 ${kind} 分支`)
  }
  /** 不允许在模板里硬编码某一条命令的内容（数据一律来自 view model） */
  for (const word of ["丘丘人", "霓裳花", "400 只", "富矿"]) {
    must(!source.includes(word), `board.html 不该写死内容「${word}」（应来自 boardData）`)
  }
})

check("帮助文本回退包含同样的命令（图挂了也得看得到）", () => {
  const text = helpText()
  const data = helpData()
  for (const item of data.helpGroup.flatMap(g => g.list)) must(text.includes(item.title), `文本回退里没有 ${item.title}`)
  must(text.split("\n").length > 5, "文本回退太短")
})

check("帮助图只有一页，且包含全部三个分组（联机 / 路线 / 帮助与运维）", () => {
  const data = helpData()
  /** 0.7.0 起照 `#meta帮助` 的数据形状：`helpCfg`（标题 + 副标题）+ `helpGroup`（分组） */
  must(data.helpCfg && data.helpCfg.title, "帮助数据缺少 helpCfg.title")
  must(data.helpCfg.subTitle, "帮助数据缺少 helpCfg.subTitle")
  const groups = data.helpGroup.map(g => g.group)
  for (const title of ["联机", "路线查询", "抽卡", "帮助与运维"]) {
    must(groups.includes(title), `帮助图缺少「${title}」分组，实际：${groups.join("、")}`)
  }
  /** 帮助入口两条：总帮助 + 抽卡子帮助（用户 2026-12-13 定的两级结构） */
  const helps = COMMANDS.filter(c => c.app === "help").map(c => c.cmd)
  must(helps.includes("#罗盘帮助"), `总帮助入口缺失，实际 ${helps.join("、")}`)
  must(helps.includes("#联机帮助"), `联机子帮助入口缺失，实际 ${helps.join("、")}`)
  must(helps.includes("#抽卡帮助"), `抽卡子帮助入口缺失，实际 ${helps.join("、")}`)

  /** 总帮助里每个模块分组都只留「模块帮助 + 模块开关」两条 */
  const expectGroups = {
    联机: ["#联机帮助", "#联机开关"],
    抽卡: ["#抽卡帮助", "#抽卡开关"],
  }
  for (const [name, titles] of Object.entries(expectGroups)) {
    const g = data.helpGroup.find(item => item.group === name)
    must(g && g.list.length === 2, `总帮助的${name}分组应只有 2 条，实际 ${g?.list.length}`)
    must(g.list.map(i => i.title).join("、") === titles.join("、"), `${name}分组内容不对：${g.list.map(i => i.title).join("、")}`)
  }
})

check("每条命令都落在正确的帮助分组里（没被兜底规则吞掉）", () => {
  /**
   * `moduleOf()` 读的是命令表里的 `module` 字段 —— 新加命令忘了填，
   * 就会被静默算进别的分组，截图上看是分组错位。这里逐条钉住。
   */
  const where = {}
  for (const g of helpData().helpGroup) for (const item of g.list) where[item.title] = g.group
  const expect = {
    "#联机帮助": "联机",
    "#更新罗盘": "帮助与运维",

    "#联机开关": "联机",
    "#路线开关": "路线查询",
    "#锄地指令": "路线查询",
  }
  for (const [title, group] of Object.entries(expect)) {
    must(where[title] === group, `「${title}」应在「${group}」分组，实际在「${where[title] ?? "（缺失）"}」`)
  }
  /**
   * 路线模块走三级结构：帮助页只留 `#锄地指令` 与 `#路线开关`，
   * 五条入口收进 `#锄地指令` 的菜单图，词条查询再往下一级（都是 `help: false`）。
   */
  for (const title of ["#路线 <词条>", "#上限与刷新", "#锄地挖矿指令", "#单人采集指令", "#萌新锄地指南", "#锄地技巧收录整合"]) {
    must(!where[title], `「${title}」不该出现在帮助页（help: false）`)
  }
})

check("帮助页的分组内顺序是「给人读的顺序」，不是 COMMANDS 的匹配顺序", () => {
  /**
   * 2026-12-06 用户提「排版顺序逻辑」：`COMMANDS` 的数组顺序是**正则匹配顺序**
   * （`#组队结束` 必须排在 `#组队` 前面），直接拿来展示会变成
   * 「收尾命令在主命令前面」「开关排在第一条」。
   *
   * 口径：主命令第一、流程命令居中（加入 → 退出 → 收尾）、`#XX开关` 一律最后。
   */
  const groups = helpData().helpGroup
  const titlesOf = name => groups.find(g => g.group === name).list.map(i => i.title)

  must(
    JSON.stringify(titlesOf("联机")) ===
      JSON.stringify(["#联机帮助", "#联机开关"]),
    `联机分组的顺序不对：${titlesOf("联机").join(" → ")}`,
  )

  /** 通用规则：任何以「开关」结尾的命令都不能排在本组第一条，也不能排在最后一条之前 */
  for (const g of groups) {
    const titles = g.list.map(i => i.title)
    const idx = titles.findIndex(t => t.endsWith("开关"))
    if (idx === -1) continue
    must(idx === titles.length - 1, `「${g.group}」的开关命令应排在最后，实际第 ${idx + 1}/${titles.length} 条：${titles.join(" → ")}`)
  }
})

check("主题样式表具备基本可读性（令牌齐全、没有模板占位符）", () => {
  const base = readText("resources/common/theme/base.css")
  const components = readText("resources/common/theme/components.css")
  const expect = [
    ["深色底", "--bg: #101219"],
    ["金色", "--gold: #ffd479"],
    ["强调色", "--accent: #7cb7ff"],
    ["主文字", "--text: #f4f6fb"],
    ["描边", "--line: rgba(255, 255, 255, 0.16)"],
  ]
  for (const [name, value] of expect) must(base.includes(value), `theme/base.css 缺少${name}（${value}）`)
  const comps = [
    ["卡片", ".card {"],
    ["页头", ".header {"],
    ["页脚", ".copyright {"],
    ["空态", ".empty-hint {"],
  ]
  for (const [name, value] of comps) must(components.includes(value), `theme/components.css 缺少${name}（${value}）`)
  /**
   * `base.css` 只在**注释**里提到 `{{fontBody}}` / `{{elemBg}}`（说明注入点），不参与渲染；
   * `components.css` 里一个 `{{` 都不该有。
   */
  must(!/\{\{/.test(components), "theme/components.css 不该有模板占位符（框架不会渲染 .css）")
})

check("样式表能被模板正确引用（用 file:// 绝对地址，不用相对路径）", () => {
  const common = commonData()
  must(common.pluginRes.startsWith("file://"), `pluginRes 应为 file:// 地址，实际 ${common.pluginRes}`)
  must(!common.resPath, "不该导出 resPath：框架的 dealTpl() 会把它覆盖成 ./resources/")
})

check("miao 资源路径指向 bot 的 miao-plugin（软依赖，缺了也只是空串）", () => {
  const common = commonData()
  must(typeof common.miaoPath === "string" && common.miaoPath.endsWith("/"), "miaoPath 应以 / 结尾")
  must(common.miaoPath.includes("miao-plugin"), `miaoPath 应指向 miao-plugin，实际 ${common.miaoPath}`)
  must(typeof common.miaoReady === "boolean", "miaoReady 应是布尔值")
  must(typeof common.elemBg === "string", "elemBg 应是字符串（可能为空串）")
  must(common.elem === "hydro", `默认元素应为 hydro，实际 ${common.elem}`)
  must(typeof common.renderScale === "number" && common.renderScale >= 1 && common.renderScale <= 3, `renderScale 应在 1–3，实际 ${common.renderScale}`)
})

check("插件自身资源目录存在且被算进 pluginRes", () => {
  const common = commonData()
  must(common.pluginRes.includes("resources/"), "pluginRes 应指向 resources/")
  must(fs.existsSync(path.join(pluginRoot, "resources", "common", "theme", "base.css")), "resources/common/theme/base.css 不存在")
  must(!fs.existsSync(path.join(pluginRoot, "resources", "common", "base.css")), "旧的兜底 base.css 应已删除（0.5.2 起只有 theme/ 一套）")
  must(!fs.existsSync(path.join(pluginRoot, "resources", "common", "style.css")), "手抄的 style.css 应已删除（§11.6.1）")
})

await finish()
