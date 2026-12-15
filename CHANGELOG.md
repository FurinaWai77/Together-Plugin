# 0.11.2

**攒抽数据与网站对齐**：bilibili「更好的原神·攒抽计算器」的数值与选项补齐，新增主线/地图/节庆，版本周期改为 42 天并支持 7.4。

- 数值：空月祝福 90/天、版本活动 1,800/版、幻想真境剧诗 1,000/期（月谕 +200）、幽境危战 450/期、深渊 800/期、商店兑换 5 纠缠/期，均按每版 2 期计；大月卡（纪行）每版 680 原石 + 4 纠缠
- 新增：主线任务（2 章/版，250 原石 + 1 纠缠/章）、地图探索（25 纠缠/块）、节庆奖励（海灯节 / 周年庆各 1600 原石邮件 + 10 纠缠签到）
- 纠缠计入：主线 / 地图 / 商店 / 节庆产出的纠缠直接加进最终抽数
- 版本：新增 7.4（无主线、开新地图）；版本按 42 天周期与游戏日期对齐，卡池数据缺失时用排期兜底
- 首充：拆成单独一项，不并入版本列，周年庆重置
- 直播激励：补 50 原石单日任务（0 天拿不到），开启最低 5 天

# 0.11.1

- 修复活动四星 UP 与常驻等权混抽的问题。角色池四星小保底按 50% 判定，武器池按 75% 判定，歪后下个四星必出当期 UP。四星与五星保底独立。
- 修正武器常驻五星的显示和定轨状态，按期次与目标名称识别。卡池空档不提前开放未来池，缺目标不替换，缺卡面显示星级和名称。
- 修正抽卡概率的目标校验、平均份数和武器保底说明。攒抽合并同版本上下半，按上海时间 04:00 换日，图上说明固定奖励和缺数据时的估算口径。
- 修复存档写入失败误报成功、Redis 异常时使用旧文件的问题。补充真实命令入口、文件与保底的回归测试。
- 抽卡文件暂时不可读时停止本次操作，保留次数、各池保底、同群其他人和个人预设。坏档无法备份时保留原件。

# 0.11.0

**改名与帮助分层**：插件改名 `Compass-Plugin`（中文标题「罗盘 · 联机 / 路线 / 抽卡」），帮助从「一页列全」改为「总帮助 + 模块子帮助」，联机与抽卡各自独立成页；旧命令不保留别名。命令 25 → 26 条。

- **改名**：目录 / 包名 `Compass-Plugin` / `compass-plugin`；代码里的 `PLUGIN` 与显示名同步；模板路径与更新转发改为按**实际目录名**解析（`PLUGIN_DIR`），目录还没改也能跑
- **帮助分层**：总帮助 `#罗盘帮助` 只列「模块帮助 + 模块开关」四组；`#联机帮助` 与 `#抽卡帮助` 各自列本模块全部指令（子帮助不列自己）
- **命令调整**：`#组队开关` → `#联机开关`；`#联机更新` → `#更新罗盘`（转发 `#更新<目录名>`）；`#抽卡概率` 的展示语法补全为 `#抽卡概率 180 [角色|武器] [垫30] [2命]`
- **数据**：十连状态 Redis key 改为 `Yz:Compass:gacha:<gid>:<qq>`，旧 key 自然过期，无需迁移
- **风险**：`#更新罗盘` 以「更新」开头，装了 MCSM-Plugin 的机器上会被它的 accept 前缀先接走；届时改用 `#罗盘更新`
- 版本号：`package.json` / README / 设计文档 / 待办 / AGENTS / test/README 同步到 0.11.0

# 0.10.0

**抽卡模块落地**：粉球、攒抽、攒抽设置、抽卡概率、模拟十连。命令 16 → 24 条，套件 15 → 20 套。

- **粉球**：`#粉球 20 原石 15000 星辉 20` 记录四项并出图，键值可连写也可用空格；再次发送是覆盖，`#清空粉球 原石` 清指定字段，`#我的粉球` 回文本；数据存 `data/gacha/users/<qq>.json`
- **接管 `#原石<数字>`**：数字 1–12 且单字段时让给 genshin 的「原石札记」月份查询，0 与 >12 归本插件；带空格或多字段一律归本插件
- **攒抽**：`#攒抽` 出四档 × 版本列表（零氪 / 小月卡 / 大小月卡 / 大小月卡 + 首充），当前版本按剩余天数、后续版本按整版；首充一次性收益只落当前版本；版本数据在 `modules/gacha/rules.js`，当前收录到 7.3
- **攒抽设置**：`#攒抽设置` 出明细图，带参数直接改（`首充 已氪 6480` / `首充 重置` / `激励 开 看播 5` / `激励 关 直播` / `跨度 2` / `重置`）
- **激励两轨**：看播与直播分开，每档是一张独立奖励卡，按累计天数相加；默认关，折算成抽数后与版本列逐列对齐
- **抽卡概率**：`#抽卡概率 180 2命` 按抽数与保底算目标概率；默认角色池、零垫、小保底、明光未知，可带 `武器` / `垫30` / `大保底` / `明光1` / `命定1` / `精2`
- **模拟十连**：`#十连` 缺省角色池第 2 个 UP，仅群内可用；卡池与卡面读 miao 的 `meta-gs`，读不到就暂停模拟；每人每天 `gacha.simDaily` 次（默认 5，0 = 不限，主人豁免），出图成功后才扣次与推进保底
- 配置：新增 `gacha.enabled` / `gacha.simDaily`（10 → 12 项），三层配置与锅巴面板同步
- 套件：新增 `gacha-parse` / `gacha-store` / `gacha-income` / `gacha-probability` / `gacha-ten`，共 20 套

# 0.9.1

群聊回执收敛、UI 基线重写，并让抽卡模块的离线模型与设计草案先入场（**未注册抽卡命令**）。

- **错误回执**：`components/base.js` 的 `safe()` 对非业务异常只回固定提示，原始堆栈留在 `error` 日志；业务参数错误（`ValidationError`）只记 `debug` 并保留用法提示
- **帮助与开关文案**：`#联机更新` 说明改为「更新本插件（仅主人）」；群开关回执把配置键换成面板名称（「启用联机」/「启用路线查询」），不再向群里暴露 `coop.enabled`
- **仅图出口**：`components/render.js` 新增 `renderImageOnly()`，只发图、失败只给固定提示，不回显数据
- **`ui-baseline` 重写**：模板 `<style>` 不再允许硬编码色值；本地主题与 Meta 上游的 `base.css` / `components.css` 分别锁定 SHA-256（统一 LF），任一端变化都需复核
- **抽卡入场**：新增 `modules/gacha/model.js`（离线概率、预算、十连模拟）、`docs/模块-抽卡设计.md` 与 `test/gacha-model.test.mjs`；`modules/gacha/` 没有 app、命令、数据与模板
- **文档清理**：移除公开群号与本机绝对路径；已删模块的残留引用、测试说明与版本号同步
- 套件：13 → 15 套（新增 `replies` / `gacha-model`），断言 238 → 246（独立目录）/ 249（含 miao 与 Meta）
- 口径：设计文档的「不做抽奖」与「抽卡」分开表述，抽卡立项为 0.10.0；`ci/profile.mjs` 与 `test/e2e/` 为外部 harness 预留，本仓库 CI 不执行

# 0.9.0


**移除生日与周年、群周报两个模块**，插件收敛为「联机 + 路线」。配置 22 → 10 项、命令 21 → 16 条、套件 22 → 13 套。

- 删除 `modules/birthday/`、`modules/report/`、`apps/birthday.js`、`apps/report.js`、`resources/birthday/`、`resources/report/`、`guoba/birthday.js`、`guoba/report.js`
- 命令：删掉 `#生日` / `#建群日` / `#生日开关` / `#周报` / `#周报开关`；`MODULES` 收敛为 `["coop", "route"]`
- 配置：`DEFAULTS` / `FIELD_RANGES` / `defSet/config.yaml` / `config/config.yaml.example` / 锅巴 schema 同步只剩联机 9 项 + 路线 1 项
- 渲染：`TPL` 去掉 `birthday/card` 与 `report/weekly`；帮助页分组由 5 个减到 3 个
- 时间工具：删除只服务于周报与生日的 `isoWeekOf` / `weekId` / `weekStart` / `weekRange` 及其私有辅助函数
- 常量：`LIMITS` 去掉周报候选环、高能片段、`sent` 上限等 7 个只服务旧模块的项
- 显示名 `PLUGIN_TITLE` → 「联机 · 路线」，`PLUGIN_DSC` → 「联机组队、路线查询」，`package.json` 的 description 同步
- 套件：删除 `birthday-{state,store,text,view}`、`report-{record,aggregate,highlight,store}`、`illustration` 共 9 套；余下 13 套的断言同步（`smoke-imports` 27 项、`config`、`guoba-schema`、`render-template`、`at-guard` 的 app 数与示例串）
- 文档：删除 `docs/模块-生日与周年.md`、`docs/模块-周报.md`；`AGENTS.md` / `README.md` / `docs/架构.md` / `docs/功能与命令.md` / `docs/配置与锅巴.md` / `docs/模块-出图与风格.md` / `docs/设计文档.md` / `docs/待办与规划.md` / `test/README.md` / `.github/workflows/ci.yml` 同步
- **文案统一**：联机模块的回执、拒绝理由、空状态与时间解析提示全部改为书面表述（去掉波浪号与「吧 / 啦」），与路线模块同一口径；帮助页四条命令说明同步
- **头像超时**：`LIMITS.avatarTimeoutMs` 此前只是常量未接线，现接入 `avatarUrlOf()`——框架的头像接口挂住时按取不到处理，交给首字色块兜底，不再拖住整张列表图
- **UID 自动识别**：`uidOf()` 在 Redis 两套键之外，新增回退到 Axiu-Plugin 的 `data/stoken/<qq>.yaml`；按 `data/PlayerData/gs` 缓存与非 `prod_` 区挑出原神账号，避免把星铁 UID 当成原神 UID
- **中文时间写法**：`#组队` 的时间参数支持 `12点` / `12点半` / `12点30` / `12点30分` / `12时30`；顺带修掉「带日期却不带目标」时退化成「今天 14 点」的问题
- **配置文案对齐**：锅巴面板「目标文字上限」的说明由「超了会被截断」改为「超过会被直接拒绝」（实际行为是拒绝而非截断），`配置与锅巴.md` 同步

# 0.8.0

**`@` 别的 bot 时不再截胡**；路线模块补齐指南图备注、支持多图词条，用户可见文案统一为书面表述。

- **转发守卫**（`components/base.js`）：新增 `forOther` getter，`safe()` 首行判断 `@` 的是不是本 bot，不是则整条 `return false` 让行。根因是框架 `lib/plugins/loader.js:374` 的 `dealText()` 在 `bot.yaml` 的 `/→#: true` 下将消息开头的 `/` 改写为 `#`——群内 `@路线查询bot /单人采集指令` 于是变成 `e.msg === "#单人采集指令"`，与本插件规则一字不差，导致本插件抢先应答了发给对方的消息（某测试群 实际发生）。真机验证：同群同一条命令，路线bot 正常回复、本插件不再抢答
- **让行口径**：`@` 的是别人 → 所有 handler 返回 `false` 且不发送任何消息；`@` 本 bot、未 @ 任何人、私聊三种情况均不受影响
- 套件：新增 `test/at-guard.test.mjs`（6 项），覆盖七个 app 的全部可运行入口 × 8 条示例命令
- **路线多图**：`catalog.js` 新增 `imagePaths()`，`build()` 支持第六段 `shots`（图片张数，默认 1），第 n 张按 `-2` / `-3` 后缀命名。`小怪a`（路线地图 + 传送指示）与 `禁传`（V4.7 + 6.5 版）各置 2 张
- **`#单人采集指令` 条数口径**：副标题与菜单入口改由 `gatherEntryCount()` 统一取数，67 → 71（12 小时组含 4 条肉类，原口径漏算）
- **路线文字补全**：`LIMITS` 新增「肉类明细」7 行与「萤火虫刷法」2 行；每日上限补 note「以掉落数量划分」；采集动物与昆虫补「吓跑后传送回来刷新」；`combo` 由 4 条补到 11 条
- **指南图备注完整引入**：综合路线补怪物组合、富矿/速矿/精矿补产出明细、肉类与矿物分组补说明、46 小时特产补「输入特产名称即可查询」；新增总览图顶部指引行 `BOARD_HINTS`
- **修正**：词条标题「遗述守卫」→「遗迹守卫」；`元能` 补别名「元能构造体」
- **文案书面化**：回执、候选列表、未命中、空查询、菜单与总览提示统一为书面表述，去除波浪号与口语
- 套件：`route-query` 24 → 27 项（分组结构、备注完整性、分批补图）；`render-template` 补新增区块与指引行断言
- 文档：`功能与命令.md` 与 `AGENTS.md` 补让行口径；`模块-路线查询.md` 全文书面化并补多图约定与文案出处；`README.md` / `待办与规划.md` / `架构.md` / `设计文档.md` 词条数 151 → 158；`test/README.md` 补 `at-guard` 并同步套件数

# 0.7.0

帮助页整页照抄 `#meta帮助`、`#上限与刷新` 补上配色、**命令优先级整体压到所有抢占规则之前**（修 `#萌新锄地指南` 被 Meta 接走）。

- **优先级**：`components/constants.js` 的 `PRIORITY` 4000 → **-200000**、`UPDATE_PRIORITY` 3000 → **-201000**。真凶不是 Atlas 的 `^#(.+)$` 兜底（10000，我们本来就比它快），而是排得更早的抢占规则——实测日志 `[#萌新锄地指南][Meta攻略(handleSuffix)]`，Meta-Plugin 的 `PREEMPT_PRIORITY = -100000` + `CODEX_SUFFIX_RULE`（`/^#…(?:攻略|指南)$/`）把「…指南」后缀整条接走，回「没有『萌新锄地』的攻略数据」。取 -200000 是为了**早于 Meta(-100000) 与 Atlas 快捷(-99999)、但不压过 Axiu(-1000000)**；我们所有规则都是 `^#…$` 整串锚定，压到最前不会误吃
- **帮助页**（用户定「完全使用 `#meta帮助` 的代码样式，背景不用照搬，本插件的所有 UI 都要以此为准」）：`resources/help/help.html` 的 `<style>` 与 body 结构逐字照抄 `Meta-Plugin/resources/codex/help.html`——`.help-group` 分组条 + `.help-grid`（3 列，`cols-1` / `cols-2` 变体）+ `.help-entry`（`.entry-cmd` 金色命令名 + `.entry-desc` 说明）；分组列数按条数选，空分组不渲染
- `resources/help/help-cfg.js` 重写：导出与 Meta 同名的 `helpCfg = { title, subTitle }` 与 `helpGroup`（原 `helpGroups` 改名），每条 `{ title: 命令, desc: 说明 }`；新增 `HELP_DESC`（15 条使用者向说明），`helpText()` 同步成 `· 命令　说明`
- **分组内顺序**（用户 2026-12-06 提「排版顺序逻辑」）：新增 `HELP_ORDER` 单独登记显示位次。`COMMANDS` 的数组顺序是**正则匹配顺序**（`#组队结束` 必须排在 `#组队` 前面，否则被吃掉），直接展示会变成「收尾命令在主命令前面」「开关排第一条」。口径：主命令第一 → 流程命令居中（加入 → 退出 → 收尾）→ `#XX开关` 一律最后；未登记的 key 按原顺序排末尾
- **整页宽度不写死**：跟着主题的 `width:fit-content; max-width:1400px` 走。实测 body 1170×1364，`.help-entry` 383px、`.entry-desc` 17px/23.8px，与 `#meta帮助` 三项完全一致（曾试过 `body{width:1400px}` 加宽到 2100px，因「完全照抄」的要求已撤销）
- **`#上限与刷新` 上色**：`resources/route/board.html` 新增 `.tone-0..3 .stat-cell`（对应 `-soft` 淡底 + `-line` 描边）、`.tone-0..3 .stat-value`、`.tone-0..3 .kv-name` 三组规则，与既有的胶囊四色同一套令牌；右侧时间列保持 `--text` 不染色
- 套件：`update-alias` 的优先级断言改 -201000 并新增「必须早于 Meta 的 -100000」；`smoke-imports` 新增「模块命令排在所有外部插件的抢占规则之前」（固定快照 rivals 表）与「不压过 Axiu 的 -1000000」；`render-template` 的 `data.helpGroups` → `data.helpGroup`、`subTitle` 断言改到 `helpCfg`，新增「帮助页照 `#meta帮助` 版式」结构门禁与「分组内顺序」门禁（三个分组的完整顺序 + 通用规则「开关必须在最后」）
- 文档：`功能与命令.md`（§2、§5 含抢占规则对照表）、`设计文档.md`、`模块-出图与风格.md`（§3 配色、新增 §6.4.1）、`README.md`、`AGENTS.md` 同步

# 0.6.1

更新别名 `#更新联机` 改名为 **`#联机更新`**：旧名在装了 MCSM-Plugin 的机器上会被整条吞掉。

- **根因**：MCSM-Plugin 的 `apps/restart.js` 在 `accept()` 里用 `/^#(安?静)?(强制)?更新/` 做**前缀匹配**（没有 `$`），命中就 `return 'return'`；框架 `lib/plugins/loader.js` 先跑 `accept()`，拿到 `'return'` 直接结束派发，后面的插件一个都看不到。它再从消息里抠插件名（`msg.replace(/#(安?静)?(强制)?更新(日志)?/, '')`），`#更新联机` 抠出「联机」，去查 `plugins/联机/.git` 等三种拼法全不存在 → 静默 `return false`，用户看到的是「发了没反应」
- `components/constants.js`：`updateSelf` 的 `cmd` 改为 `#联机更新`，`reg` 从 `/^#更新(?:联机|Compass-Plugin|together-plugin)$/` 改为 `/^#联机更新$/`——把「更新」挪到词尾，就落不进 MCSM 的前缀
- **旧名不保留兼容**：`#更新联机` 在那台机器上本来就发不出效果，留着只会让人以为命令还在
- 转发逻辑一行未动：`modules/update/index.js` 的 `FORWARD_MSG` 仍是 `#更新Compass-Plugin`（框架的 `getPlugin()` 认目录名）
- 要强制更新本插件，直接发框架的 `#强制更新Compass-Plugin`
- 套件：`update-alias` 的「三种写法」改为「只认整串 `#联机更新`、旧名不复活」，并**新增一条**「所有命令都不以 `#更新` 开头」——逐条扫 `COMMANDS`，防止以后又加回被吞的名字；`smoke-imports` 的示例串与负向断言同步
- 文档：`功能与命令.md`（§1 命令表、§2 规则、§5 整节重写含根因）、`架构.md`、`设计文档.md`（套件表、命令表脚注）、`README.md`、`test/README.md`、`AGENTS.md` 同步

# 0.6.0

路线模块**五条总览命令全部改成 HTML 出图**，正文（表格 / 清单 / 文档链接）画进图里，不再依赖静态 PNG 与纯文本。

- 新增 `resources/route/board.html`：**一张模板吃五条命令**，按 `group.kind` 分支画五种块——`chips`（词条胶囊）、`stats`（三列数值）、`rows`（键值行）、`list`（名称 + 说明）、`links`（文档链接框）；骨架与 `menu.html` 同款（`page--elem` + `head-card` / `body-card` / `foot-card`）
- 胶囊按分组在**金 / 蓝 / 紫 / 绿**四色间轮换（`.tone-0`–`.tone-3`，颜色全走 `:root` 令牌）：几十个同色胶囊糊成一片看着累
- `catalog.js` 新增 `LIMITS`（每日上限 / 背包上限 / 刷新时间三张表，25 条数值），成为 `#上限与刷新` 的唯一数据源，出图与文本回退共用
- `catalog.js` 的 `BOARDS` 删掉 `images` 字段；`resources/route/img/index/` 四张 PNG 一并删除（本来也从未落地）
- `modules/route/view.js` 重写：新增 `boardData(key)`，产出 `{ title, desc, groupName, summaryText, groups, tip, pending, pendingText }`；分组构造器分五种，未知 key 返回 `null`
- `modules/route/index.js`：`showBoard(ctx, e, key)` 增加 `e` 参数，改走 `renderOrFallback` + `TPL.routeBoard`；`apps/route.js` 五处调用同步传 `this.e`
- `constants.js` 新增 `BOARD_TIPS`（五条命令各自的页脚提示）与 `PENDING_TEXT`
- `#锄地技巧收录整合` 的正文仍在腾讯文档，图上标一枚「内容整理中」，**不假装做完**（`DOCS.tips.pending` 驱动）
- `text.js` 的 `limitsText()` 改为从 `LIMITS` 生成，与图同源
- 套件：`route-query` 删掉「占位图 + 文本」「tips 只回文本」两条，新增「五条总览都走 HTML 出图」「五条文本回退各带正文」「tips 的 pending 字段」「五条 view model 的分组结构」四条；`render-template` 新增「路线总览图五种版式都能渲染」
- 文档：`模块-路线查询.md`（§1.4 / §1.5 / §3 / §5.3）、`架构.md`、`功能与命令.md`、`模块-出图与风格.md`（图片清单加一行）、`README.md` 同步

# 0.5.2

UI 全线换成 **Meta-Plugin 的主题**（用户指定以 `#meta帮助` 的代码样式为准），五个模板重做，旧的 miao layout 与分档缩放整体删除。

- 新增 `resources/common/theme/base.css`（220 行，9.0KB）与 `theme/components.css`（540 行，16.1KB）：逐字照抄 Meta-Plugin，**只改两处**——`@font-face` 移出（改由模板注入，因为字体引用 miao 的绝对路径）、`.page--elem` 默认底图从 Meta 的 `page-hydro.webp` 改为 `none`（改由模板注入 miao 的 `bg-hydro.webp`）
- 五个模板全部重写为 `page--elem` + `.page-inner` + `head-card` / `body-card` / `foot-card`：帮助、联机列表、生日贺卡（单人 / 合并 / 周年三种形态）、群周报、路线菜单
- 缩放改为**唯一一条路**：`<body style="zoom:{{renderScale}}">`，`RENDER_SCALE = 1.5`。删除 `sys.scale`、`scaleAttr()`、`LIMITS.renderScale`、`TPL_SCALE`——`transform:scale` 不参与布局，长图会被裁；`zoom` 参与布局，框架 `body.boundingBox()` 量得到放大后的高度
- `commonData()` 重写：删 `cssHref` / `cardBg` / `logo` / `fontFamily` / `fontDisplay`；加 `themeBaseCss` / `themeComponentsCss` / `themeFontFace` / `themeArt` / `renderScale`
- `components/font.js` 加 `themeFontFaceCss()`：生成族名 `YS` / `Number` 的 `@font-face`，指向 miao 的 `HYWH-65W.woff` / `tttgbnumber.woff`；miao 缺席返回空串，字体回落系统字体
- `resources/help/help-cfg.js` 去掉 `colCount` 与「行 → 列」二维切分：列数交给 CSS Grid，`helpData()` 只给 `{ title, helpGroups:[{group, list:[{title}]}] }`
- 帮助页按 Meta `codex/help.html` 重做：`.help-group` 分组条（`--card-2` 底 + 4px 蓝左线 + 8px 圆角）、`.help-grid` 三列、`.entry-cmd` 19px 金色；**命令之间不画分割线**
- 路线菜单的 `.entry-row` 同样去掉 `border-bottom`，只靠 `padding` 分距（用户 2026-12-06 定：指令之间不用分割线）
- 删除 `resources/common/base.css`（旧兜底样式，已无人引用）
- 套件：`render-template` 的「模板都走 miao layout」「link cssHref」「miao 类名」三条断言改成主题口径（新增「模板都走主题版式」「模板 link 的是 theme/ 下两份样式表」「模板用的是主题卡片结构」）；`ui-baseline` 的资源清单改为 `elemBg` / `fontBody` / `fontNumber` / 两份主题 CSS，色值白名单改成「模板 `<style>` 里一个十六进制色值都不许有」
- 文档：`模块-出图与风格.md` 整册重写（§1 视觉基线、§6 演进史与「与 Meta 的两处差异」）；`架构.md`、`设计文档.md`（D8、v10）、四个模块册、`待办与规划.md` 同步
- **定时任务降噪**：`联机扫描` / `周报落盘` / `周报结算` 加 `log: false`，不再每分钟打「开始处理 / 完成」（框架 `startTask()` 默认走 `mark` 级）
- **生日扫描改为每天一次**：cron 由 `birthday.notifyHour` 生成（`0 0 <notifyHour> * * *`，默认 `0 0 9 * * *`），不再每分钟空转；`sweep()` 里的 hour 校验保留作兜底。代价是图挂了当天不自动补发
- 套件：`smoke-imports` 新增「高频 cron 一律 log:false」与「生日扫描每天只跑一次且小时取配置」两条断言

# 0.5.1

路线模块改成**三级结构**，并补上缺图时的通用占位图。帮助页精简为只留入口。

- 新增 `#锄地指令`：菜单图（五条入口 + 九个分类带词条数），走 HTML 渲染；151 条词条**不进菜单**（全列会有 3000px 高，且词条本就该按需查）
- 三级结构：一级 `#锄地指令`（在帮助页）→ 二级五条入口 → 三级 `#路线 <词条>`；后两级标 `help: false`，命令照常可用
- 帮助页精简：`COMMANDS` 新增 `help` 字段（默认显示，`false` 不进帮助图）；「路线查询」分组只剩 `#锄地指令` 与 `#路线开关`
- 帮助菜单去掉描述与权限两列、去掉下方小字，只留命令名；页脚不变
- 新增 `modules/route/view.js`：菜单的 view model（纯数据，不拼 HTML）
- 新增 `resources/route/menu.html`：830px 版心、五条入口卡 + 三列分类网格；`TPL` / `TPL_SCALE` 各加一条 `route`
- 新增 `resources/route/img/placeholder.png`：通用占位图，深色卡片 + 金色标题
- 缺图时发「**占位图 + 同源文本**」一条消息（`makeMsg` 支持数组混排），不再只剩裸文字；真图丢进 `img/<分类>/<id>.jpg` 即自动生效，不用改词条表
- `images` 为空的命令（`#锄地技巧收录整合`）**不挂占位图**：设计上就没有图，只回文档链接——给「永远不会有图」的命令挂「图待补」等于承诺一件不会发生的事
- `modules/route/text.js` 加 `menuText()`（菜单图的文本回退）；`constants.js` 加 `MENU_CMD` / `MENU_TIP`
- `apps/route.js` 加第七条 rule；`#锄地指令` 与 `#锄地挖矿指令` 靠 `$` 锚定区分
- 套件：`route-query` 21 → 24 项（菜单文本、占位图在位、缺图发两段）；`render-template` 补 `route/menu` 数据构造与帮助分组断言；`smoke-imports` 补示例串与两条命令的边界
- 文档：路线查询册加 §1.5 三级结构、出图册加菜单图一行、功能与命令册命令表 20 → 21 条

# 0.5.0

路线查询模块开放：一个词查到路线图、刷新周期与每日上限。**板块顺序**：联机 → 路线 → 生日 → 周报。

- 新增 `modules/route/` 五个文件：`catalog.js` 唯一数据源（9 类 / 5 个刷新周期 / 5 张总览 / 151 条词条）、`query.js` 五级降级匹配（纯函数）、`text.js` 文本与回退、`constants.js` 固定文案、`index.js` 业务编排与发图
- 新增 `apps/route.js`：六条 rule，**不挂定时任务**（路线图是静态图片，没有要按时算的东西）
- 命令全部用 `#` 前缀：`#路线 <词条>`、`#上限与刷新`、`#锄地挖矿指令`、`#单人采集指令`、`#萌新锄地指南`、`#锄地技巧收录整合`、`#路线开关`
- 五条入口名**照抄原路线查询 bot**，群里原来怎么发还怎么发；`#路线` 是新增的统一入口，两者共存
- 匹配五级降级：标题精确 → 别名精确 → 唯一包含 → 多命中列前 8 个候选 → 没找到给引导；**不做模糊纠错**（编辑距离会把「蘑菇」纠到「蕈猪」）
- 别名按群里真会打的写法收：`qq人`、`减6`、`鱼肉三连`、`富矿` 都认；`#路线 列表` / `#路线 全部` 这类空泛词当没写词条
- 发图口径：静态 PNG 走 `segment.image("file://" + 绝对路径)`，**不经 puppeteer**；必须用字符串拼接而非 `pathToFileURL()`，因为框架的 `Bot.Buffer()` 不解码百分号
- 降级：图缺文件回同源文本并 `return true`（返 false 会被 Atlas 的 `^#(.+)$` 兜底接走）；发送失败只记日志回文本，不重试
- `components/constants.js`：`COMMANDS` 13 → 20 条，**每条新增显式 `module` 字段**（早先按 key 前缀推断，路线命令猜不出来会被兜底算进群周报）；`MODULES` 加 `route`；`PLUGIN_TITLE` 改「联机 · 路线 · 生日 · 周报」
- `resources/help/help-cfg.js`：`GROUPS` 四组 → 五组，`moduleOf()` 改为直接读 `cmd.module`
- 配置加一项 `route.enabled`（四层同步：`DEFAULTS` / `defSet/config.yaml` / `config/config.yaml.example` / `guoba/route.js`），面板分组头同步加「路线查询」
- `apps/admin.js` 加 `#路线开关`；帮助图一页列 20 条命令
- 新增 `test/route-query.test.mjs`（21 项）：词条表一致性、别名不撞车、归一化、五级降级、空泛词、文本回退、图缺时的返回码、私聊拒绝、图片逐张核对（没图时跳过）
- `smoke-imports` 补七个 app、`#路线` 与 `#路线开关` 的边界、每条命令都有 `module`；`render-template` 补路线分组的七条命令
- 新增 `docs/模块-路线查询.md`；设计文档升 v8，架构 / 功能与命令 / 配置与锅巴 / 出图与风格 / 待办与规划同步更新
- **路线图图片资产还没补**（`resources/route/img/` 为空）：现在所有词条都回同源文本，功能可用、不缺信息；图片与版式重写留到 0.5.1

# 0.4.1

补齐设计文档 §14 与实现之间的两套测试缺口，并加上 GitHub CI。

- 新增 `test/bindings.test.mjs`（26 项）：群昵称 / UID / 游戏昵称 / 头像四段的降级路径，含 redis 缺失、`pickMember` 抛错、头像只认 `https?://`、10 分钟缓存与 `clearBindingsCache`
- 新增 `test/illustration.test.mjs`（15 项）：立绘候选池扫描与排序、10 分钟缓存、`elemOf` 读元素、`pickPortrait` 同人同年稳定、无立绘时贺卡退化
- `birthday-view` 拆出立绘部分（292 → 177 行），只留卡片组装与合并判定
- 修 `components/bindings.js` 漏 `await`：`pickMember` 是异步的，漏掉会让它抛的错变成未捕获的 Promise 拒绝，`try/catch` 抓不到
- 修 `resources/birthday/card.html`：没有立绘时整块收掉（`.card-body.no-portrait`），不再留 45% 宽的空色块
- 修 `modules/birthday/view.js` 的立绘缓存不认 `miaoDir`：不同资源根共用一份池子会让测试互相污染；`cardData` / `foundingCardData` 补上 `miaoDir` 透传
- `gameNameOf` 的 miao 加载器改为可注入（`loadPlayer`）：部署目录旁边就是真实 miao，直接 `import` 会持有句柄导致进程不退出、套件超时被杀
- 新增 `.github/workflows/ci.yml`（CI v7）：push / PR 跑全量套件，Node 24 + `TZ=Asia/Shanghai`；缺前置的套件跳过而非失败，跳过数写进 Step Summary
- 修 CI 首次运行失败：`yaml` / `art-template` 在云端没有 bot 根可借，7 个套件在 import 阶段 `ERR_MODULE_NOT_FOUND` 秒失败。新增「安装测试依赖」一步（`npm install --no-save`，不写 `package.json`、不生成锁文件）
- 设计文档 §14 删掉重复的 `smoke-imports` 行，`bindings` / `illustration` 两行扩写成完整覆盖描述

# 0.4.0

周报模块开放：群里聊一周，周一自动出图。

- 新增 `modules/report/` 七个文件：`state.js` 采集与汇总（纯函数）、`store.js` 群级读写与批量落盘、`highlight.js` 高能片段、`view.js` 周报图数据、`text.js` 同源文本回退、`constants.js` 固定文案、`index.js` 业务编排
- 新增周报模板 `resources/report/weekly.html`：750px 版心、四格数字、活跃榜、24 根 CSS 柱的活跃时段、高能片段、本周日子
- `components/time.js` 新增 ISO 周函数 `isoWeekOf` / `weekId` / `weekStart` / `weekRange`（+08:00 周一首日，跨年按本周周四定年份）
- `apps/report.js` 接上真实业务：`init()` 里挂 `Bot.on("message.group")`，并用 `addCleanup` 在卸载 / 热重载时注销，避免监听器重复注册导致计数翻倍
- 采集走内存计数，两条 cron 分别负责「每分钟落盘」与「每小时结算 + 到点发送」；不用 `setInterval`，热重载不会漏清理
- 周界：周一零点整切周，上周汇总搬进 `last`；启动时发现落后多周只收尾一次，**不补算中间缺失的周**
- 高能片段：只在候选环里按被回复数取前 3，生成图时临时 `get_msg` 取回、清理、截断 24 字；取不到写「（原文已取不到）」，带图片/语音的候选整条跳过；**原文不落库、不写日志**
- `report.highlight=false` 时连候选环都不维护；`report.showContent=false` 时连取都不取
- 群开关关掉后，已采集的当前周数据在下次落盘时清空（§10.5）
- `#周报` 由 `ready: false` 改为开放：没有上周数据时按「本周至今」生成并标注（未完整）；总条数低于 `minMessages` 回「这周群里有点安静，下周再报~」
- 新增四套回归：`report-record`（19 项）、`report-aggregate`（16 项）、`report-highlight`（12 项）、`report-store`（16 项）
- `render-template` 补 `report/weekly` 的样例数据与渲染断言；`smoke-imports` 的「未实现命令」用例改为验数据不足的降级
- `ui-baseline` 的白名单补 `#90e800`（环比上涨的达标绿，miao 自己也在用）
# 0.3.3

部署目录改为 `git clone` 布局，`#更新联机` 在真机上真正可用。

- `#更新联机` 本身没有改动（0.3.1 的实现保留）：转发给框架 `plugins/other/update.js` 的逻辑不变
- 真正的问题在部署侧：`<bot根>/plugins/Compass-Plugin` 原来是复制进去的普通目录，没有 `.git`，框架 `getPlugin()` 查不到就静默 `return false`，表现为「发出去没反应」
- 现已删除旧目录并 `git clone` 到同一位置，`.git` 就位，框架能识别为可更新插件
- 运行时文件未受影响：`config/config.yaml` 与 `data/coop/*.json` 都在 `.gitignore` 里，克隆后从备份还原

# 0.3.2

帮助命令合并成一条：`#组队帮助` / `#生日帮助` → `#联机帮助`。

- `components/constants.js`：`coopHelp` + `birthdayHelp` 两条合并为 `helpSelf`（`#联机帮助`，`app: "help"`）
- `apps/help.js`：rule 只剩一条，`replyHelp(page)` 改为 `helpSelf()`
- `resources/help/help-cfg.js`：`helpData()` / `helpText()` 去掉 `page` 参数；页头不再有副标题
- `resources/help/help.html`：删掉 `.head-box .label` 副标题块
- 引导文案跟着改：联机列表图页脚与生日贺卡页脚的「#组队帮助 / #生日帮助」→「#联机帮助」
- 测试：`smoke-imports` 的示例串与帮助回退用例改用 `#联机帮助`；`render-template` 的「两页副标题不同」换成「单页包含全部四组」
- `#组队帮助` / `#生日帮助` **不再保留别名**，发出去会落到别的插件（或没有响应）

# 0.3.1

更新简写：`#更新联机` 直接更新本插件，并保证不被别的插件的兜底规则接走。

- 新增 `apps/update.js`（`CompassUpdate`）：**只转发不实现**，git / 依赖安装 / 失败分类 / 自动重启全部复用框架 `plugins/other/update.js`
- 新增 `modules/update/index.js`：`forwardUpdate()` 用 `Object.create(e)` 造影子事件，只把 `msg` 换成 `#更新Compass-Plugin`，不改原事件
- `#更新联机` 与 `#更新Compass-Plugin` / `#更新together-plugin` 三种写法都认，且整串匹配（`#更新联机 强制` 不接，交回框架）
- 新增 `UPDATE_PRIORITY = 3000`：排在 Atlas-Plugin 的 `^#(.+)$` 兜底（默认 10000）与三条模块命令（4000）之前，避免消息被接走却不认识
- 本插件目录不是 git 仓库时回人话并给解法，不再像框架那样静默 `return false`
- 新增回归 `update-alias`（9 项）：正则边界、转发串、优先级、影子事件不污染原事件、非仓库目录的报错文案
- `resources/help/help-cfg.js`：帮助图新增「运维」分组

# 0.3.0

生日与周年模块开放：登记生日、入群周年、建群周年，当天自动发贺卡。

- 新增 `modules/birthday/` 六个文件：`state.js` 日子计算（纯函数）、`store.js` 群级读写、`view.js` 贺卡数据与立绘选择、`text.js` 文案、`constants.js` 固定文案、`index.js` 业务编排
- 新增贺卡模板 `resources/birthday/card.html`：750px 版心、左 45% 立绘 + 右 55% 信息、立绘底部 80px 渐隐、斑马行合并卡、群周年卡三套分支
- `apps/birthday.js` 接上真实业务，并挂每小时整点的扫描任务（只在 `notifyHour` 那个整点干活）
- `#生日`：不带参数列最近的日子（最多 10 行，按「下一次发生」升序、跨年顺延）；带日期登记（`3-14` / `1998-03-14`）；带「删除」清除
- `#建群日 <YYYY-MM-DD>`：master 设置建群日，决定建群周年
- 入群周年自动生效：从群成员表的 `join_time` 推，当年入群不算周年，跨年按「入群 N 周年」
- 立绘按 `sha1(groupId + qq + year)` 取模选 miao 角色图，同人同年稳定；元素底取该角色自己的 `elem`，取不到退 `hydro`
- 贺卡「一起玩过 N 次」由 `apps/birthday.js` 从联机 `stats` 读好经 `sweep({ playsOf })` 注入（三模块互不 import 的约定不变）
- 发图成功才写 `sent`：图挂了下一个整点补发，不会出现「标记写了但没发出去」
- 同一天超过 3 人合并成一张列表卡（每人一行 32px 头像 + 昵称 + 类型，不显示立绘）
- 新增回归四套：`birthday-state`（36 项）、`birthday-store`（15 项）、`birthday-text`（20 项）、`birthday-view`（26 项）
- `components/render.js`：新增 `renderDirect()`，走框架 puppeteer 直接截图（cron 拿不到 `e.runtime`）；`templateData()` 展开顺序改为业务数据覆盖公共默认值
- `components/constants.js`：`#生日` / `#建群日` 转为 `ready: true`，新增 `TPL_SCALE.birthday`
- `docs/设计文档.md`：`#生日` 列表口径统一到 §9.2（原来 §6.1 写「本月与下月」、§9.2 写「下一次发生升序」），`#组队解散` 的 recent 口径、跨模块 `playsOf` 注入方式同步订正

已知限制：

- 周报（0.4.0）仍是「还没开放」
- 贺卡只验到模板渲染与三套分支截图，真机排版属于 1.0.0 验收
- 农历生日不做（§17 待定）

# 0.2.1

出图 UI 底座改造：模板不再手抄 miao 的样式，改为直接引用 miao 的 `common.css` 并沿用它的 layout 结构（`.head-box` / `.cont` / `.cont-title` / `.copyright`）。

- 新增 `resources/common/base.css` 作为**兜底**样式：只在 miao 不在场时被 link，保住版心与可读性，不追求与 miao 一致
- 删除 `resources/common/style.css`（手抄 miao 九条变量的那一份，§11.6.1 的根因）
- `components/render.js`：`commonData()` 增加 `cssHref`（miao 在 → miao 的 `common.css`；不在 → `base.css`）、`elem` / `elemBg`（固定 `hydro`）、`fontFamily` / `fontDisplay`；新增 `scaleAttr()` 与 `templateData()`
- `sys.scale` 由数字改为 miao 的 `style=transform:scale(x)` 字符串——传数字会展开成非法属性、缩放**静默失效**
- 新增 `TPL_SCALE`（帮助 1.2、联机 1.4）与 `LIMITS.renderScale = 2`，对齐 miao 的 `renderScale = 200` 基准
- 列表图 `resources/coop/board.html` 重做：整页 `bg-hydro.webp` 底、`.head-box` NZBZ 大标题、每队一张 `.cont`、成员行走 `.cont-table` 斑马行、48px 圆头像（`member.getAvatarUrl()`，1h 缓存 / 500 条上限 / 失败回落首字）、底部「最近结束」与 `.copyright` 页脚
- 帮助图 `resources/help/help.html` 重做：830px 版心、三列命令表（`.help-title` 金色 16px / `.help-desc` 13px / `.help-who` 灰字），命令之间**不画分割线**
- `resources/help/help-cfg.js`：`helpData()` 预切 `rows`（每行三列，末行补空单元格），模板只做两层 `{{each}}`
- `components/bindings.js`：新增 `avatarUrlOf()`，`bindingOf()` 一并返回 `avatar`；头像 URL 只交给浏览器加载，不下载转 base64
- `components/constants.js`：`botRoot()` 增加 `COMPASS_BOT_ROOT` 与 `test/.bot-root` 两级兜底，供独立 checkout 找到 miao 资源
- 新增回归一套 `test/ui-baseline.test.mjs`：从 miao 的 `common.css` 读出版心 600px、`.head-box .title` 36px、`.cont` 圆角与 `card-bg.png`、金色 `#d3bc8e`、`.copyright` 14px、三族字体、hydro 底图等关键值，与本插件模板比对——miao 哪天改版这里先红
- `test/render-template.test.mjs` 按新口径重写视觉断言：查 `elem-` 类名、`{{sys.scale}}` 属性位、`cssHref` 指向、miao 类名使用情况、`scaleAttr()` 形状

已知限制：

- 生日（0.3.0）与周报（0.4.0）仍是「还没开放」
- `ui-baseline` 依赖本机 miao-plugin；miao 不在场时整套跳过（不算失败，也不算通过）
# 0.2.0

联机模块开放：开队 / 预约 / 上下车 / 收车 / 解散 / 到期 / 提醒 / 战绩，全部可用。

- 新增 `modules/coop/` 六个文件：`state.js` 状态机（纯函数）、`store.js` 群级读写、`stats.js` 收队统计与 recent、`view.js` 列表图数据、`text.js` 回执文案、`constants.js` 固定文案
- 新增 `modules/coop/index.js` 业务编排：命令入口统一走 `mutateCoop` 拿群级锁，`sweep()` 供定时任务调用
- 新增列表图 `resources/coop/board.html`：600px 版心、每队一张卡、满员与预约标记、成员三段信息、空群引导
- `apps/coop.js` 接上真实业务，并挂每分钟的 `sweep` 定时任务（到期收队 + 到点提醒 + 到点开始通知）
- 预约：`#组队 周本 明天 20:30` / `12-25 20:30` / `20:30` 三种写法，解析不了不猜；预约队的有效期从开始时间算
- 重启自愈：开始时间已过但不超过 30 分钟的补发一次到点提醒，更早的只置标记
- `components/json-file.js` 重写群级锁：超时**不**释放锁、任务异常单独归 `task-failed`，修掉锁链永久卡死的问题
- `#组队结束` / `#组队解散` / `#组队` / `#上车` / `#下车` 从「还没开放」转为正式实现
- 新增回归三套：`coop-time`（时间解析）、`coop-state`（状态机）、`coop-stats`（统计与 recent）、`coop-store`（原子写与群级锁）

已知限制：

- 生日（0.3.0）与周报（0.4.0）仍是「还没开放」
- 列表图只验到模板渲染，真实排版属于真机验收

# 0.1.0

首个版本：只交付骨架与底座，三个业务模块留了入口但未实现。

- 新增 `index.js` 薄加载器：生成配置 → 建数据目录 → 动态加载 `apps/` 下的插件类
- 新增 `apps/` 五个入口：`coop` / `birthday` / `report` / `help` / `admin`
- 新增 `components/` 九件底座：常量与命令表、三层配置、渲染、字体、版本、日志、JSON 原子读写、群级开关
- 新增 `defSet/config.yaml` + `config/config.yaml.example`：21 项配置（联机 9 / 生日 4 / 周报 8）
- 新增锅巴面板：三个分组、21 个字段、保存前逐键校验、失败时一个字节都不写
- 新增帮助图 `resources/help/help.html` + `resources/common/style.css`（照 miao 视觉基线）
- 新增 `test/` 四套回归：配置三层、锅巴面板、渲染模板、导入冒烟

已知限制：

- 联机 / 生日 / 周报的命令入口已挂上，命中时回「还没开放」
- 只做了帮助图一个模板，其余模板随各自模块补齐

## 历史设计变更（早期方案）

| 项 | v3 | v4 |
|---|---|---|
| 第二模块 | 祈愿墙（许愿 / 还愿 / 墙体图） | 纪念册（生日 / 周年 / 祝福 / 月历 / 贺卡 / 档案卡） |
| 数据源 | 纯手动登记 | 生日手动 + 入群周年与组队次数自动 |
| 出图 | 组队列表 + 祈愿墙 + 帮助 | 组队列表 + 月历 + 贺卡 + 档案卡 + 帮助 |
| 配置 | 13 项 | 18 项 |

| 项 | v4 | v5 |
|---|---|---|
| 日子类型 | 生日 + 自定义纪念日 + 入群周年 + 建群周年 | 只保留生日 / 入群周年 / 建群周年 |
| 角色生日 | 月历可选标注 | 移除 |
| 建群日 | 锅巴全局配置 | 群级数据，`#建群日` 设置 |
| 配置 | 18 项 | 15 项 |
| 命令 | 20 条 | 17 条 |

| 项 | v5 | v6 |
|---|---|---|
| 插件名 | DirtSeason-Plugin（赛季已无） | **Compass-Plugin** |
| 模块 | 联机 + 生日与周年 | 联机 + 生日与周年 + **群周报** |
| 纪念册形态 | 月历 / 档案卡 / 祝福 / 贺卡 | 只留登记 + 列表 + 贺卡（用户：只要生日与周年） |
| 周报 | — | 内存计数 + 60s 落盘；周一自动出图；高能片段临时取原文 |
| 配置 | 15 项 | 21 项（联机 9 + 生日 4 + 周报 8） |
| 命令 | 17 条 | **13 条正则**（`COMMANDS` 实际条数；帮助图展示 12 条 `ready` 命令 + 1 条未开放的 `#周报`）。`#更新联机` 在 0.3.1 追加、`#组队帮助` / `#生日帮助` 在 0.3.2 合并为 `#联机帮助`；更新别名在 0.6.1 改为 `#联机更新`（避开 MCSM-Plugin 的 accept 前缀） |
| 测试 | 14 套 | 20 套（0.4.0 落地：新增 `report-record` / `report-aggregate` / `report-highlight` / `report-store`，补齐 `bindings` / `illustration`）；0.4.1 起接 GitHub CI v7，缺前置的套件跳过而非失败 |
| 文档 | 11 册 | 9 册入库（设计文档 + 8 册专题），另有 `docs/private/` 不入库 |

| 项 | v6 | v7 | v8 |
|---|---|---|---|
| 版本 | 0.4.1 | **0.5.0** | **0.5.1** |
| 模块 | 联机 + 生日与周年 + 群周报 | 联机 + **路线查询** + 生日与周年 + 群周报 | 同 v7 |
| 路线来源 | — | 照着重写原「路线查询bot」的词条与五条入口名，**不与它对接**；词条表落在 `modules/route/catalog.js` | 同 v7 |
| 出图方式 | 全部 HTML + puppeteer | 路线是**静态 PNG**，走 `segment.image`，不经 puppeteer；其余仍是 HTML | 同上；**唯一例外**是 `#锄地指令` 的菜单图，走模板链 |
| 命令层级 | — | 扁平（20 条全在帮助页） | 路线**分三级**（`#锄地指令` → 五条入口 → `#路线 <词条>`），后两级 `help: false` |
| 缺图表现 | — | 回同源文本 | 发「**通用占位图 + 同源文本**」一条消息 |
| 配置 | 21 项（联机 9 + 生日 4 + 周报 8） | 22 项（联机 9 + **路线 1** + 生日 4 + 周报 8） | 同 v7 |
| 命令 | 13 条正则 | **20 条正则**（路线 7 条：`#路线` 与五条入口 + `#路线开关`） | **21 条正则**（路线 8 条：新增 `#锄地指令`） |
| 数据文件 | 3 个（coop / birthday / report） | 仍是 3 个——路线无状态，不落盘 | 同 v7 |
| 测试 | 20 套 | **21 套**（新增 `route-query`） | 21 套（`route-query` 21 → 24 项） |
| 文档 | 9 册入库 | **10 册入库**（新增 `docs/模块-路线查询.md`） | 同 v7 |
| 显示名 | 联机 · 生日 · 周报 | 联机 · 路线 · 生日 · 周报 | 同 v7 |
