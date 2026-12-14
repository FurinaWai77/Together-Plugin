/**
 * 帮助图的文案数据
 *
 * 命令清单**不在这里手写**：`components/constants.js` 的 COMMANDS 是唯一来源，
 * 这里只做「按模块分组 + 给每条一句说明」的排版，所以新增命令不用改两个地方。
 *
 * 2026-12-06 用户定：帮助页**完全使用 `#meta帮助` 的代码样式**，因此导出的数据形状
 * 与 Meta-Plugin `resources/help/help-cfg.js` 对齐 —— `helpCfg`（标题 + 副标题）
 * 与 `helpGroup`（分组数组，每项 `{ group, cols?, list: [{ title, desc }] }`），
 * 模板逐字消费这两个键。文案口径也照它：说明一句说完、不写配置键与文件名。
 */
import { COMMANDS } from "../../components/constants.js"

/** 帮助页标题与副标题（照 Meta 的 helpCfg 结构） */
export const helpCfg = {
  title: "罗盘帮助",
  subTitle: "Compass-Plugin · 各模块入口",
}

/** 帮助图分三组：两个业务模块 + 帮助与运维 */
const GROUPS = [
  { module: "coop", title: "联机" },
  { module: "route", title: "路线查询" },
  { module: "gacha", title: "抽卡" },
  { module: "meta", title: "帮助与运维" },
]

/**
 * 分组内的**显示顺序**（0.7.0 补，2026-12-06 用户提「排版顺序逻辑」）
 *
 * 为什么不直接用 `COMMANDS` 的数组顺序：那个顺序是**正则匹配顺序**
 * （`#组队结束` 必须排在 `#组队` 前面，否则会被 `^#组队(?:\s+(.+))?$` 吃掉），
 * 拿它当展示顺序就会出现「收尾命令在主命令前面」「开关排在第一条」这种读起来别扭的排列。
 *
 * 展示顺序的口径（每个分组都适用）：
 *   ① 主命令（不带参数就能用、用得最多的那条）排第一
 *   ② 参与类命令居中，按「加入 → 退出 → 收尾」的自然流程
 *   ③ `#XX开关` 一律**收到最后**：它是运维命令，不是日常要发的
 *
 * 没在这张表里登记的 key 会按 `COMMANDS` 的原顺序排在末尾（新增命令不会凭空消失）。
 */
const HELP_ORDER = {
  /** 总帮助只列「模块帮助 + 模块开关」，具体命令在各自的子帮助页 */
  coop: ["coopHelp", "coopSwitch"],
  route: ["routeMenu", "routeSwitch"],
  gacha: ["gachaHelp", "gachaSwitch"],
  meta: ["helpSelf", "updateSelf"],
}

/**
 * 帮助页里每条命令的说明
 *
 * 单独一张表，不去改 `COMMANDS.desc`：那里的说明是写给维护者看的
 * （「计入 recent 与 stats」这类），帮助页要的是给使用者看的一句人话。
 * 新增命令忘了在这里补一行时，`test/render-template.test.mjs` 会点名报出来。
 */
const HELP_DESC = {
  coopFinish: "正常收车，计入战绩",
  coopDissolve: "直接解散，不计战绩",
  coopBoard: "查看本群队伍；带参数可立即发起或预约",
  coopJoin: "加入队伍；省略编号时加入唯一进行中的队伍",
  coopLeave: "退出队伍；省略编号时退出自己所在的队伍",
  coopSwitch: "切换本群联机模块开关",
  routeMenu: "路线查询的总菜单",
  routeSwitch: "切换本群路线查询开关",
  coopHelp: "查看联机模块的全部指令",
  gachaHelp: "查看抽卡模块的全部指令",
  gachaSave: "各版本能攒多少抽",
  gachaSaveSettings: "查看或修改攒抽设置",
  gachaProbability: "按抽数与保底算目标概率",
  gachaTen: "#武器十连、#常驻十连。活动四星歪后下次必 UP",
  gachaPink: "记录粉球四项并出图",
  gachaPinkClear: "清空点名的字段",
  gachaPinkQuery: "查看已记录的数量",
  gachaSwitch: "切换本群抽卡开关",
  helpSelf: "查看本页帮助",
  updateSelf: "更新本插件（仅主人）",
}

/**
 * 帮助页数据
 *
 * 只有一页：命令清单是全量（只列 ready 的），所以不需要按模块分页。
 *
 * `help: false` 的命令（如 `#路线 <词条>`）不进帮助页：它们是发出去给二级内容的入口，
 * 占着总表只会把真正要人记的命令挤下去。
 */
/** 联机子帮助页的组内顺序：按「发起 → 加入 → 退出 → 收尾 → 运维」排 */
const COOP_HELP_ORDER = ["coopBoard", "coopJoin", "coopLeave", "coopFinish", "coopDissolve", "coopSwitch"]

/**
 * 联机模块的子帮助页
 *
 * 与抽卡子帮助同一形状：只列本模块的 ready 命令（不含子帮助自身）。
 */
export function coopHelpData() {
  const list = COMMANDS.filter(c => c.ready && c.module === "coop" && c.key !== "coopHelp")
    .sort((a, b) => {
      const ai = COOP_HELP_ORDER.indexOf(a.key)
      const bi = COOP_HELP_ORDER.indexOf(b.key)
      return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi)
    })
    .map(c => ({ title: c.cmd, desc: HELP_DESC[c.key] || c.desc }))
  return {
    helpCfg: { title: "联机帮助", subTitle: "Compass-Plugin · 联机指令" },
    helpGroup: [{ group: "联机", list }],
  }
}

/** 抽卡子帮助页的组内顺序：按「记录 → 计算 → 模拟 → 运维」排 */
const GACHA_HELP_ORDER = [
  "gachaPink",
  "gachaPinkQuery",
  "gachaPinkClear",
  "gachaSave",
  "gachaSaveSettings",
  "gachaProbability",
  "gachaTen",
  "gachaSwitch",
]

/**
 * 抽卡模块的子帮助页
 *
 * 总帮助页只留 `#抽卡帮助` 与 `#抽卡开关`，其余抽卡命令都在这页里 ——
 * 这一页就是「能涵盖全部抽卡指令的最少数量」。
 */
export function gachaHelpData() {
  /** 子帮助页不列自己（用户 2026-12-13 定） */
  const list = COMMANDS.filter(c => c.ready && c.module === "gacha" && c.key !== "gachaHelp")
    .sort((a, b) => {
      const ai = GACHA_HELP_ORDER.indexOf(a.key)
      const bi = GACHA_HELP_ORDER.indexOf(b.key)
      return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi)
    })
    .map(c => ({ title: c.cmd, desc: HELP_DESC[c.key] || c.desc }))
  return {
    helpCfg: { title: "抽卡帮助", subTitle: "Compass-Plugin · 抽卡指令" },
    helpGroup: [{ group: "抽卡", list }],
  }
}

export function helpData() {
  const helpGroup = GROUPS.map(g => {
    const list = COMMANDS.filter(c => c.ready && c.help !== false && c.module === g.module)
      .sort((a, b) => orderOf(g.module, a.key) - orderOf(g.module, b.key))
      .map(c => ({
        title: c.cmd,
        desc: HELP_DESC[c.key] || c.desc,
      }))
    return { group: g.title, list }
  }).filter(g => g.list.length)

  return { helpCfg, helpGroup }
}

/**
 * 取某条命令在本分组里的显示位次
 *
 * 在 `HELP_ORDER` 里登记过的按登记顺序；没登记的给一个大数，让它排到末尾
 * （`COMMANDS` 的 `Array.prototype.sort` 是稳定的，未登记的之间仍保持原顺序）。
 */
function orderOf(module, key) {
  const order = HELP_ORDER[module] || []
  const i = order.indexOf(key)
  return i === -1 ? order.length + 100 : i
}

/** 抽卡子帮助的纯文本回退 */
export function gachaHelpText() {
  const data = gachaHelpData()
  const lines = [data.helpCfg.title]
  for (const g of data.helpGroup) {
    lines.push("", `【${g.group}】`)
    for (const item of g.list) lines.push(`· ${item.title}　${item.desc}`)
  }
  return lines.join("\n")
}

/** 联机子帮助的纯文本回退 */
export function coopHelpText() {
  const data = coopHelpData()
  const lines = [data.helpCfg.title]
  for (const g of data.helpGroup) {
    lines.push("", `【${g.group}】`)
    for (const item of g.list) lines.push(`· ${item.title}　${item.desc}`)
  }
  return lines.join("\n")
}

/** 帮助图的纯文本回退（图挂了也得能看到命令） */
export function helpText() {
  const data = helpData()
  const lines = [data.helpCfg.title]
  for (const g of data.helpGroup) {
    lines.push("", `【${g.group}】`)
    for (const item of g.list) lines.push(`· ${item.title}　${item.desc}`)
  }
  return lines.join("\n")
}
