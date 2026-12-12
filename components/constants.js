/**
 * 插件级常量：名字、命令表与正则、路径、上限
 *
 * 这里是**唯一来源**：app 只引用 `REG.<key>`，帮助图只引用 `COMMANDS`，
 * 测试断言两者与实际挂上的规则一致（见 test/smoke-imports.test.mjs）。
 */
import fs from "node:fs"
import path from "node:path"

export const PLUGIN = "Compass-Plugin"
export const PLUGIN_TITLE = "罗盘 · 联机 / 路线 / 抽卡"
export const PLUGIN_DSC = "联机组队、路线查询、抽卡模拟"
/**
 * 模块命令统一优先级：**排在所有外部插件之前**（数字越小越先跑）
 *
 * 0.7.0 起从 4000 压到 -200000，起因是实测被 Meta-Plugin 抢走：
 * `#萌新锄地指南` 命中它的 `CODEX_SUFFIX_RULE`（`…(?:攻略|指南)` 后缀式），
 * 它用 `PREEMPT_PRIORITY = -100000` 抢占，日志里表现为
 * `[#萌新锄地指南][Meta攻略(handleSuffix)] → [Meta] 没有「萌新锄地」的攻略数据`。
 *
 * 现有竞争者（框架 `loader.js:124` 按 priority 升序派发，命中后 `return`）：
 *   Axiu 抽卡记录 -1000000（`^#更新抽卡记录$` 等，与我们的命令不重叠）
 *   Meta 攻略 / 帮助 -100000（后缀式 `攻略|指南`、`#攻略帮助`）
 *   Atlas 快捷入口 -99999（`#<角色><图鉴|天赋|命座|…>` 后缀式）
 *   miao 查询类 50、Atlas 兜底 `^#(.+)$` 10000
 *
 * 取 -200000 而不是「刚好压过 -100000」的 -100001：留一档余量，
 * 免得上游哪天再把 Meta 往前挪。**我们全部正则都是 `^#…$` 整串锚定**，
 * 压到最前也不会误吃别人的命令；模块关闭时仍 `return false` 放行。
 */
export const PRIORITY = -200000

/**
 * 更新简写的优先级（比模块命令再靠前一档）
 *
 * `#更新罗盘` 的竞争者同样是 Atlas 的 `^#(.+)$` 兜底（默认 10000）。更新是运维命令，
 * 一旦排在别人后面，症状是「发出去没反应」——消息被接住又不认识，比「抢了别人的命令」
 * 难查得多。所以比模块命令再靠前 1000，保持「运维最优先」的语义。
 */
export const UPDATE_PRIORITY = -201000

/** 插件根目录（components/ 的上一层） */
export const pluginRoot = path.resolve(import.meta.dirname, "..")

/** 实际目录名：目录还没跟着改名时，模板路径与更新转发都以它为准 */
export const PLUGIN_DIR = path.basename(pluginRoot)

/**
 * 协议级上限：写进数据格式或模板结构，不做成配置项
 *
 * 与 config 的区别：这些改了会让**已有数据**读不出来（比如候选环长度、sent 上限），
 * 所以不给锅巴开关。
 */
export const LIMITS = {
  /** data/coop 的 recent 保留条数 */
  recentMax: 20,
  /** stats.goals 保留的目标种类 */
  goalsTop: 5,
  /** 群级锁等待上限（毫秒） */
  lockWaitMs: 10000,
  /** 头像缓存上限（条）与单张超时（毫秒），§11.2 */
  avatarCacheMax: 500,
  avatarTimeoutMs: 5000,
}

/**
 * 整页元素底（§11.6.2）
 *
 * 联机与路线固定使用 hydro（深蓝星空）。
 */
export const DEFAULT_ELEM = "hydro"

/**
 * 命令表
 *
 * - `reg` 是正则的**唯一来源**，app 的 rule 直接引用 `REG[key]`
 * - `app` 决定这条命令挂在哪个 app 文件上，测试据此核对「声明的都挂上了」
 * - `module` 决定帮助图把它归到哪一组，以及模块开关管不管它
 *   显式声明，避免按 key 前缀误判分组。
 * - `ready` 标记本版本是否已实现：帮助图只列 `ready` 的，避免宣传还没做的命令
 * - `help: false` 表示**不进帮助图**但命令照常可用（路线查询这类「发出去给二级内容」的入口）
 * - **顺序即 app 内 rule 的顺序**：`#组队结束` / `#组队解散` 必须排在 `#组队` 之前，
 *   否则 `#组队` 的正则会先把它们吃掉（框架按 rule 数组顺序匹配）
 */
export const COMMANDS = [
  {
    key: "coopFinish",
    module: "coop",
    cmd: "#组队结束 <编号>",
    app: "coop",
    who: "发起人 / 管理",
    out: "文本",
    ready: true,
    /** 总帮助页只留 #联机帮助 与 #联机开关，其余进联机子帮助页 */
    help: false,
    reg: /^#组队结束\s*(\d+)?$/,
    desc: "正常收车，计入 recent 与 stats",
  },
  {
    key: "coopDissolve",
    module: "coop",
    cmd: "#组队解散 <编号>",
    app: "coop",
    who: "发起人 / 管理",
    out: "文本",
    ready: true,
    /** 总帮助页只留 #联机帮助 与 #联机开关，其余进联机子帮助页 */
    help: false,
    reg: /^#组队解散\s*(\d+)?$/,
    desc: "直接解散，只记 recent，不计 stats",
  },
  {
    key: "coopBoard",
    module: "coop",
    cmd: "#组队 [目标] [时间]",
    app: "coop",
    who: "所有人",
    out: "图 / 文本",
    ready: true,
    /** 总帮助页只留 #联机帮助 与 #联机开关，其余进联机子帮助页 */
    help: false,
    reg: /^#组队(?:\s+(.+))?$/,
    desc: "不带参数看本群队伍；带参数立即发起或预约发起",
  },
  {
    key: "coopJoin",
    module: "coop",
    cmd: "#上车 [编号]",
    app: "coop",
    who: "所有人",
    out: "文本",
    ready: true,
    /** 总帮助页只留 #联机帮助 与 #联机开关，其余进联机子帮助页 */
    help: false,
    reg: /^#上车\s*(\d+)?$/,
    desc: "加入队伍；不编号时进唯一进行中的车",
  },
  {
    key: "coopLeave",
    module: "coop",
    cmd: "#下车 [编号]",
    app: "coop",
    who: "所有人",
    out: "文本",
    ready: true,
    /** 总帮助页只留 #联机帮助 与 #联机开关，其余进联机子帮助页 */
    help: false,
    reg: /^#下车\s*(\d+)?$/,
    desc: "退出队伍；不编号时退自己所在的唯一一队",
  },
  {
    key: "routeMenu",
    module: "route",
    cmd: "#锄地指令",
    app: "route",
    who: "所有人",
    out: "图 / 文本",
    ready: true,
    reg: /^#锄地指令$/,
    desc: "五条入口与词条分类的总菜单",
  },
  {
    key: "routeQuery",
    module: "route",
    cmd: "#路线 <词条>",
    app: "route",
    who: "所有人",
    out: "图 / 文本",
    ready: true,
    /** 词条查询是三级入口，总帮助页只留 #锄地指令，这条不占位置 */
    help: false,
    reg: /^#路线(?:\s+(.+))?$/,
    desc: "按词条查路线图；不带参数给查询引导",
  },
  {
    key: "routeLimits",
    module: "route",
    cmd: "#上限与刷新",
    app: "route",
    who: "所有人",
    out: "图 / 文本",
    ready: true,
    /** 三级入口：从 #锄地指令 的菜单图进来，不占总帮助页的位置 */
    help: false,
    reg: /^#上限与刷新$/,
    desc: "每日获取上限、背包上限与材料刷新时间",
  },
  {
    key: "routeMining",
    module: "route",
    cmd: "#锄地挖矿指令",
    app: "route",
    who: "所有人",
    out: "图 / 文本",
    ready: true,
    help: false,
    reg: /^#锄地挖矿指令$/,
    desc: "怪物、肉类、矿物的全部可查词条",
  },
  {
    key: "routeGather",
    module: "route",
    cmd: "#单人采集指令",
    app: "route",
    who: "所有人",
    out: "图 / 文本",
    ready: true,
    help: false,
    reg: /^#单人采集指令$/,
    desc: "按刷新周期排列的单人采集物",
  },
  {
    key: "routeStarter",
    module: "route",
    cmd: "#萌新锄地指南",
    app: "route",
    who: "所有人",
    out: "图 / 文本",
    ready: true,
    help: false,
    reg: /^#萌新锄地指南$/,
    desc: "路线名（-6 / +6V2 / 6+2 / 小怪a / 禁传 / 富矿 / 速矿）的含义",
  },
  {
    key: "routeTips",
    module: "route",
    cmd: "#锄地技巧收录整合",
    app: "route",
    who: "所有人",
    out: "文本",
    ready: true,
    help: false,
    reg: /^#锄地技巧收录整合$/,
    desc: "锄地技巧与冷知识合集的文档链接",
  },
  {
    key: "gachaSwitch",
    module: "gacha",
    cmd: "#抽卡开关",
    app: "admin",
    who: "master",
    out: "文本",
    ready: true,
    reg: /^#抽卡开关$/,
    desc: "切换本群抽卡模块开关",
  },
  {
    key: "routeSwitch",
    module: "route",
    cmd: "#路线开关",
    app: "admin",
    who: "master",
    out: "文本",
    ready: true,
    reg: /^#路线开关$/,
    desc: "切换本群路线查询开关",
  },
  {
    key: "helpSelf",
    module: "meta",
    cmd: "#罗盘帮助",
    app: "help",
    who: "所有人",
    out: "图",
    ready: true,
    /** 帮助自身不列进帮助页（用户 2026-12-13 定） */
    help: false,
    reg: /^#罗盘帮助$/,
    desc: "总帮助：各模块入口一页",
  },
  {
    key: "coopSwitch",
    module: "coop",
    cmd: "#联机开关",
    app: "admin",
    who: "master",
    out: "文本",
    ready: true,
    reg: /^#联机开关$/,
    desc: "切换本群联机模块开关",
  },
  {
    key: "updateSelf",
    module: "meta",
    cmd: "#更新罗盘",
    app: "update",
    who: "master",
    out: "文本",
    ready: true,
    /** 命名约束见 docs/功能与命令.md §4。 */
    reg: /^#更新罗盘$/,
    desc: "更新本插件（转发给框架的 #更新<目录名>）",
  },
  {
    key: "coopHelp",
    module: "coop",
    cmd: "#联机帮助",
    app: "help",
    who: "所有人",
    out: "图",
    ready: true,
    reg: /^#联机帮助$/,
    desc: "联机模块的子帮助：全部指令一页",
  },
  {
    key: "gachaHelp",
    module: "gacha",
    cmd: "#抽卡帮助",
    app: "help",
    who: "所有人",
    out: "图",
    ready: true,
    reg: /^#抽卡帮助$/,
    desc: "抽卡模块的子帮助：全部指令一页",
  },
  {
    key: "gachaPink",
    module: "gacha",
    cmd: "#粉球 20 原石 15000",
    app: "gacha",
    who: "所有人",
    out: "图",
    ready: true,
    /** 总帮助页只留 #抽卡帮助 与 #抽卡开关，其余进子帮助页 */
    help: false,
    /** 键值连写与空格两种写法都认；`#原石1..12` 让给 genshin 的月份查询（设计文档 §二） */
    reg: /^#(?:粉球|原石|星辉|结晶)(?=$|\s|\d).*/,
    desc: "记录粉球四项并出图，只改写到的字段",
  },
  {
    key: "gachaSave",
    module: "gacha",
    cmd: "#攒抽",
    app: "gacha",
    who: "所有人",
    out: "图",
    ready: true,
    help: false,
    reg: /^#攒抽$/,
    desc: "四档 × 版本列表的攒抽估算",
  },
  {
    key: "gachaSaveSettings",
    module: "gacha",
    cmd: "#攒抽设置",
    app: "gacha",
    who: "所有人",
    out: "图 / 文本",
    ready: true,
    help: false,
    reg: /^#攒抽设置(?:\s+.*)?$/,
    desc: "查看或修改攒抽设置（首充、激励两轨、列跨度）",
  },
  {
    key: "gachaProbability",
    module: "gacha",
    cmd: "#抽卡概率 180 [角色|武器] [垫30] [2命]",
    app: "gacha",
    who: "所有人",
    out: "图",
    ready: true,
    help: false,
    reg: /^#抽卡概率(?:\s+.*)?$/,
    desc: "按抽数与保底状态算目标概率与分档",
  },
  {
    key: "gachaTen",
    module: "gacha",
    cmd: "#十连 [武器|常驻]",
    app: "gacha",
    who: "所有人",
    out: "图",
    ready: true,
    help: false,
    /** 与 genshin 插件一致：`武器` / `常驻` / `2` 可出现在「十连」两侧任意位置 */
    reg: /^#?(?:角色|武器|池|常驻|[12])*十连(?:角色|武器|池|常驻|[12])*$/,
    desc: "模拟十连，缺省角色池第 1 个 UP；每天限次",
  },
  {
    key: "gachaPinkClear",
    module: "gacha",
    cmd: "#清空粉球",
    app: "gacha",
    who: "所有人",
    out: "图",
    ready: true,
    help: false,
    reg: /^#清空(?:粉球|原石|星辉|结晶).*/,
    desc: "把点名的字段清零，其余不动",
  },
  {
    key: "gachaPinkQuery",
    module: "gacha",
    cmd: "#我的粉球",
    app: "gacha",
    who: "所有人",
    out: "文本",
    ready: true,
    help: false,
    reg: /^#我的粉球$/,
    desc: "查看已记录的粉球四项与当前可抽",
  },
]

/** key → 正则，app 的 rule 只引用这里 */
export const REG = Object.fromEntries(COMMANDS.map(c => [c.key, c.reg]))

/** 本版本已经能用的命令（帮助图与测试都以此为准） */
export const READY_COMMANDS = COMMANDS.filter(c => c.ready)

/** 各模块的固定键，state.json 与开关命令共用（顺序即开关命令回执里的列举顺序） */
export const MODULES = ["coop", "route", "gacha"]

export const MODULE_TITLES = { coop: "联机", route: "路线", gacha: "抽卡" }

/**
 * miao 资源根目录（绝对路径）
 *
 * 三级兜底：环境变量 `TOGETHER_BOT_ROOT` → 插件根下的 `test/.bot-root` 文件
 * → 按插件自己的位置推 bot 根（`<bot>/plugins/<插件>`）→ cwd。
 * 只读引用，不复制资源（设计文档 D8）。
 *
 * 后两级是为**独立 checkout**（不在 `<bot根>/plugins/` 下开发）留的：
 * 那种布局下按位置推不出来，只能显式告诉它 bot 在哪。
 * `test/.bot-root` 是本机路径，已 gitignore，不随仓库分发。
 */
export const botRoot = () => {
  const explicit = String(process.env.TOGETHER_BOT_ROOT ?? "").trim()
  if (explicit) return explicit

  try {
    const hint = fs.readFileSync(path.join(pluginRoot, "test", ".bot-root"), "utf8").trim()
    if (hint) return hint
  } catch {
    /** 没有提示文件就走下一级 */
  }

  const pluginsDir = path.dirname(pluginRoot)
  return path.basename(pluginsDir) === "plugins" ? path.dirname(pluginsDir) : process.cwd()
}

export const miaoResDir = () => path.join(botRoot(), "plugins", "miao-plugin", "resources")
