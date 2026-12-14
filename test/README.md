# Compass-Plugin · 回归套件

## 怎么跑

```bash
node test/run.mjs              # 跑全部
node test/run.mjs --list       # 只列清单
node test/run.mjs config guoba # 只跑文件名含这些关键词的套件
pnpm test                      # 等价于 node test/run.mjs
```

单套超时默认 120 秒，可用 `COMPASS_TEST_TIMEOUT_MS` 调；超时按**失败**计并杀掉整棵进程树。

## 两种运行环境

套件必须在下面两种目录里跑出同样结果：

| 环境 | 特征 | 期望 |
| --- | --- | --- |
| 独立 checkout | 无兄弟插件 | 模板和本地主题照常检查，缺少哪个插件就跳过其资源断言 |
| 部署目录 | miao 和 Meta 均可用 | 额外核对字体、底图与上游主题 |

两条纪律保证这件事：

- 会 `import("../../miao-plugin/...")` 的代码，加载器必须可注入（`gameNameOf` 的 `loadPlayer`），否则部署目录会真的把 miao 加载进来，进程不退出 → 表现为「套件超时被杀」
- 读 miao 资源的 view 函数要接受显式 `miaoDir`，套件传伪造目录，不依赖磁盘上有没有真 miao

## CI

CI 运行全量套件，外部资源缺失会在套件明细中标为跳过。

CI 上**必须先装两份依赖**（就是下面「独立 checkout」那两行）：

```bash
npm install --no-save --no-audit --no-fund "yaml@^2.9.1" "art-template@^4.13.2"
```

云端没有 bot 根、也没有本机那两条 Junction，不装就会在 import 阶段 `ERR_MODULE_NOT_FOUND`，表现为「7 个套件秒失败、日志里只有 exit code 1」。`--no-save` 保证装完 `git status` 仍干净、也不生成 `package-lock.json`。

## 当前套件（0.11.1）

| 套件 | 验什么 |
| --- | --- |
| `config.test.mjs` | 配置三层：`defSet/config.yaml` 占位符、`config/config.yaml.example` 参考值、`components/config.js` 的 `DEFAULTS` 三者键与值必须一致；`yamlValue` 的转义、数值范围、坏值回退、`reloadConfig` 原地改写 |
| `guoba-schema.test.mjs` | 锅巴面板：schema 字段与 `CONFIG_FIELDS` 一一对应、分组头在最前、数值 min/max 与 `FIELD_RANGES` 一致；`getConfigData` / `setConfigData` 的读写与**保存失败时一个字节都不写** |
| `render-template.test.mjs` | 编译并渲染四个模板，检查帮助分组与命令、队伍与成员、空状态及共享主题 |
| `ui-baseline.test.mjs` | 模板 style 不硬编码颜色，本地主题摘要、miao 字体与 hydro 底图、Meta 两份主题文件的摘要；摘要变红表示需要复核，不等于本插件出错 |
| `replies.test.mjs` | 参数提示、异常脱敏、群开关、两人联机流程、仅图片出口 |
| `gacha-model.test.mjs` | 概率与预算复算、实际命令入口、开关与原石月份让行 |
| `gacha-banner.test.mjs` | 四星 UP 边界与固定种子分布、歪后必出、跨期换目标、五星槽位与名单缺失 |
| `gacha-parse.test.mjs` | 粉球解析：连写与空格等价、覆盖语义、`#原石1..12` 让行 genshin、清空只清点名字段、可抽数折算与余数 |
| `gacha-ten-order.test.mjs` | 十连卡面顺序：按星级降序（五星→四星→三星），同星级角色优先，同类保持抽到的先后 |
| `gacha-ten.test.mjs` | 模拟十连：命令解析、五星命名（目标/常驻/另一把 UP）、次数与换日、跨日只清次数、并发、发送失败、Redis 与文件到期和写入中断 |
| `gacha-probability.test.mjs` | 抽卡概率：默认值、池别专属参数、抽数与垫抽范围、非法输入、百分比与命座折算、120 抽与 180 抽的平均命座、精炼期望、目标 2 命 10.5% |
| `gacha-income.test.mjs` | 攒抽计算：首充 13,080 与扣减、激励两轨按档相加、四档原石与折算、当前版本按剩余天数、跨度与设置落地 |
| `gacha-store.test.mjs` | 抽卡用户预设：出厂值不落盘、改过才写、坏文件与越界值自愈、同一个人并发写不丢更新、粉球图 view model 字段齐全 |
| `gacha-read.test.mjs` | 抽卡读档保护：首次读取、发图后合并、个人预设读取和修改、坏档无法备份、群档用户表格式异常 |
| `smoke-imports.test.mjs` | 入口：`index.js` 导出的五个 app 能被 `new`、rule 与命令清单一一对应、`#组队结束/解散` 排在 `#组队` 之前、`#路线` 与 `#路线开关` 各走各的、更新别名排在 Atlas 兜底之前、出图成功 `return true` / 回退文本 `return false`、task 的 `fnc` 是函数 |
| `route-query.test.mjs` | 路线：词条表 id/title 唯一、分类与刷新周期都在枚举里、别名不跨词条撞车、图片路径等于 `img/<分类>/<id>.jpg`；`normalize` 全角转半角；五级降级（标题精确 / 别名精确 / 唯一包含 / 多命中给候选 / 没找到）、不做模糊纠错、空泛词当没写词条；五个总览的文本回退；图缺时 `showBoard` 仍 `return true`、私聊抛 `ValidationError`；图都到位时逐张核对大小（没图就跳过） |
| `update-alias.test.mjs` | 更新别名：`#更新罗盘` 只认整串（旧名 `#更新联机` 不复活）、「不以更新开头」的例外只放 #更新罗盘、转发串是插件目录名、优先级 -201000 排在 Atlas 兜底（10000）之前、影子事件只换 `msg` 不污染原事件、目录不是 git 仓库时抛人话而不是静默 |
| `at-guard.test.mjs` | 转发守卫：`@` 的是别的 bot 时五个 app 的所有可运行入口一律 `return false` 且不发送消息；`@` 本 bot、未 @ 任何人、私聊三种情况不误伤；`e.at` 为数组时也能判定 |
| `coop-time.test.mjs` | 时间解析：三种写法、跨天跨月跨年、`02-29` 平年顺延、超 `scheduleMaxDays` 拒绝、非法输入一律报错不猜、目标里的数字与冒号不误切 |
| `coop-state.test.mjs` | 状态机：建队与上限、一人一队、满员、上下车、队长顺延、自动解散、收车 / 解散 / 到期、提前提醒不重发、重启自愈的 30 分钟窗口 |
| `coop-stats.test.mjs` | 统计：`done` 才计、`expired` 与解散不计、`goals` 只留前 5、`lastPlayAt` 取最大、`recent` 截断到 20 条 |
| `coop-store.test.mjs` | 数据：原子写不留 `.tmp`、坏文件改名重建、群级锁串行、**超时后任务体不执行**、任务异常不卡死锁、`listGroups` 只认纯数字文件名 |
| `bindings.test.mjs` | 三段信息：群昵称（名片 → 昵称 → `QQ 尾号`）与 10 分钟缓存、UID 两套键、redis 缺失或报错返回空串、游戏昵称在 miao 缺席时返回空、头像只认 `https?://` 且失败也缓存、`bindingOf` 的 `uidText` / `nameText` 三态、批量去重与单点失败不拖垮整批 |
不跑 puppeteer：套件只验数据形状与模板能否编译，真实排版属于真机验收。

## 环境隔离

`test/env.mjs` **必须是每个套件的第一条 import**。

原因：`components/config.js` 在模块求值时就 `loadConfig()` 并导出 `config` 快照，而 ESM 的静态 import 先于文件顶层代码执行 —— 先 import 再设环境变量来不及。把「设环境变量 + 重载配置」收进一个模块，用 import 顺序保证时序。

它做的事：

- `COMPASS_TEST_PATHS=1` 打开环境变量闸门（`testPathsAllowed()` 只认 `1/true/yes/on`）
- `COMPASS_CONFIG` 指向 `test/.test-tmp/env-*/config.yaml`（从 `config/config.yaml.example` 复制）
- `COMPASS_DATA_DIR` 指向同一个临时目录下的 `data/`
- 设完做一次**自检**：路径没落进临时目录就直接抛，避免套件写脏仓库

临时产物全部在 `test/.test-tmp/`（已 gitignore），跑完不删，出问题好翻现场。

## 独立 checkout（不在 `<bot根>/plugins/` 下）怎么跑

框架已有的 `yaml` / `art-template` 是插件运行的硬依赖，但**本仓库不把它们写进 `package.json`**——写进去会和 bot 根统一管理的 pnpm workspace 锁文件打架（同目录的 `abyss-queue` 也是这个口径）。

所以独立 checkout 跑套件前，先把框架那两份借过来。两种做法任选：

```bash
# 做法一：临时装一份（不写进 package.json）
npm install --no-save --package-lock=false yaml@^2.9.1 art-template@^4.13.2
```

```powershell
# 做法二（Windows 推荐）：直接把 bot 的包目录链接过来，不落任何声明
New-Item -ItemType Junction -Path node_modules\yaml -Target "<bot根>\node_modules\yaml"
New-Item -ItemType Junction -Path node_modules\art-template -Target "<bot根>\node_modules\art-template"
```

装好之后 `node test/run.mjs` 就能跑。缺依赖时套件会在 import 阶段直接报 `ERR_MODULE_NOT_FOUND`，不会静默跳过。

## 加套件时的约定

- 文件名 `<主题>.test.mjs`，`run.mjs` 自动发现，不用登记
- 第一条 import 必须是 `./env.mjs`
- 用 `_helper.mjs` 的 `createChecker` / `must`，别自己写断言器
- 涉及框架全局（`plugin` / `logger` / `segment` / `Bot`）时先 `installFrameworkStubs()`，**必须在 import 插件代码之前**
- 异步用例要 `await check(...)`，否则断言结果会在 `finish()` 之后才到
- 只写 `test/.test-tmp/`，不碰 `data/` 与 `config/`

## 外部资源核对

设置 COMPASS_BOT_ROOT 指向隔离的 <bot根>，按标准布局放置 plugins/miao-plugin 与 plugins/Meta-Plugin。运行 node test/run.mjs ui-baseline。miao 按实际文件检查。Meta 1917262 与本地的字体、底图注入及练度专用组件有差异，不能直接比较两份文件是否相同。套件分别核对 base.css 与 components.css 的本地和上游 SHA-256（换行统一为 LF）。任一摘要变化都需审阅差异并检查模板，再更新对应摘要。

## 框架场景草案

ci/profile.mjs 和 test/e2e/ 供 Yunzai-Plugin-CI 试接入。使用合成群、无账号、无生产数据的干净实例，需另在框架中执行。检查应用加载日志和回执，保留图片，人工确认看板成员和指南内容。框架安装目录名与 Compass-Plugin 的大小写一致后再另测更新转发，隔离测试不触发实际更新。原工作流继续运行本地回归。
