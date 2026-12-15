# Compass-Plugin

云崽插件：联机组队、路线查询、抽卡模拟。文档入口是 `docs/设计文档.md`（决策与约束），**改行为前先读它**；
实现口径按主题拆在 `docs/` 下的实现专题（架构 / 功能与命令 / 模块-联机 / 模块-路线查询 /
模块-出图与风格 / 配置与锅巴 / 待办与规划），索引见设计文档开头。

## 硬约束

- **不新增第三方依赖**：只用框架已有的 `yaml` / `art-template` / `puppeteer` / `segment` / `logger` / `Bot`
- **不写插件目录之外**：数据落 `data/`，配置落 `config/`，临时产物落 `test/.test-tmp/`
- **不执行 git 操作**：`add` / `commit` / `push` 一律由用户自己做
- **不加没要求的功能**：只做设计文档里写了的东西，不擅自发散

## 分层

| 目录 | 职责 | 禁止 |
| --- | --- | --- |
| `apps/` | 解析消息、调 modules、调渲染、`e.reply` | 直接读写数据文件 |
| `modules/<功能>/` | 业务规则、读写自己的 JSON、生成渲染数据 | 互相 import、直接发消息 |
| `components/` | 纯函数与共享服务（配置、渲染、字体、JSON 读写…） | 持业务状态 |
| `resources/` | 模板与静态资源 | 写文件 |

两个业务模块（coop / route）互不 import，跨模块数据一律经 `apps/` 传。

`modules/gacha/` 是 0.11.2 的抽卡模块：粉球、攒抽、抽卡概率、模拟十连已挂载（`apps/gacha.js` + 9 条命令 + 用户预设 `data/gacha/users/<qq>.json`）；十连的**次数与保底状态存 Redis**（`Yz:Compass:gacha:<gid>:<qq>`，14 天过期，Redis 不在场时回落 `data/gacha/<gid>.json`）；`rules.js` 是版本收入表（当前只收录到 7.3），`model.js` 是**离线概率模型**，`pool.js` 读 miao 的当期卡池。活动四星按 `guaranteed4` 单独保底，定轨按期次和名称识别。

`modules/route/` 是唯一**完全无状态**的业务模块：不读也不写 `data/`、不挂定时任务、不 import 其它模块，词条表是代码里的常量。

`modules/update/` 不是业务模块：它只把 `#更新罗盘` 转发给框架的 `plugins/other/update.js`，**不许自己实现 git / 重启**（否则会和框架的行为分叉，漏掉「远程地址错误 / 合并冲突 / `package.json` 变了才装依赖」这些分支）。

### `modules/coop/` 的文件分工（0.2.0 起）

| 文件 | 职责 |
| --- | --- |
| `state.js` | 状态机，**纯函数**：`now` 由调用方注入，不碰 IO，不 import store |
| `store.js` | 群级读写：`readCoop` / `writeCoop` / `mutateCoop`（拿锁）/ `listGroups` |
| `stats.js` | 收队统计与 `recent`，只有 `done` 计战绩 |
| `view.js` | 列表图的 view model，只做数据不做文案判断 |
| `text.js` | 回执与文本回退，所有面向用户的句子都在这里 |
| `constants.js` | 固定文案（空状态、提示语），`text.js` 与 `view.js` 共用 |
| `index.js` | 业务编排：命令入口 + `sweep()`，唯一会 `throw ValidationError` 的一层 |

`apps/coop.js` 只做「正则取参数 → 调 `modules/coop/index.js` → 把异常交给 `safe()`」，不写业务判断。

### `modules/route/` 的文件分工（0.5.0 起）

| 文件 | 职责 |
| --- | --- |
| `catalog.js` | **唯一数据源**：`CATEGORIES` 9 类 / `REFRESH` 5 类 / `BOARDS` 5 张总览 / `LIMITS` 5 张表 / `DOCS` 两条外链 / `ENTRIES` 158 条；加词条只改这里 |
| `query.js` | 匹配，**纯函数**：`normalize` / `buildIndex` / `search` 五级降级（标题精确 → 别名精确 → 唯一包含 → 多命中 → 没找到） |
| `text.js` | 词条文本、候选列表、五张总览的文本回退，所有面向用户的句子都在这里 |
| `view.js` | 两张图的 view model：`menuData()`（菜单）+ `boardData(key)`（五条总览），只组装数据不拼 HTML |
| `constants.js` | 固定文案（`NEED_GROUP_TEXT` / `MISSING_IMAGE_TEXT` / `QUERY_TIP` / `CATALOG_CMD` / `BOARD_TIPS` / `BOARD_HINTS` / `PENDING_TEXT`） |
| `index.js` | 业务编排：命令入口 + 发图，唯一会 `throw ValidationError` 的一层 |

`apps/route.js` 同样只做参数与异常处理，**没有 `task`**：路线图与总览图都是静态内容，不需要定时任务。

### 路线模块的三条硬约束

1. **图片必须用 `"file://" + 绝对路径.replace(/\\/g, "/")`**，不能用 `pathToFileURL()`：框架的 `Bot.Buffer()` 只做 `replace(/^file:\/\//, "")` + `fs.statSync`，**不解码百分号**，编码过的路径会读不到文件。
2. **图缺了回同源文本并 `return true`**，不能 `return false`：命令已经处理过了，返 false 会把消息让给 Atlas-Plugin 的 `^#(.+)$` 兜底，表现成「发出去多出一条图鉴」。
3. **不做模糊纠错**：编辑距离会把「蘑菇」纠到「蕈猪」。匹配只认标题与别名，`note` 里的长句不参与。

## 命令与正则

- 正则的**唯一来源**是 `components/constants.js` 的 `COMMANDS`，`REG` 由它派生
- 帮助文案从同一份 `COMMANDS` 生成（`resources/help/help-cfg.js`），不手写第二份
- 每条命令必须写显式 `module` 字段（`coop` / `route` / `meta`）：帮助分组直接读它。早先靠 key 前缀猜，路线命令猜不出来会被兜底算进错误的分组
- `ready: false` 的命令表示「入口已挂、业务未实现」，命中时回「还没开放」并 `return true`
- **未命中一律 `return false`**，把命令让给别的插件；命中后不要 `return false`（那等于没处理）
- **`@` 的是别人时一律让行（0.8.0 起）**：`components/base.js` 的 `safe()` 首行判断 `forOther`，命中即 `return false` 且不发送任何消息。原因是框架 `dealText()` 的 `/→#` 会把 `@某个别的 bot /命令` 改写成 `#命令`，与本插件规则一字不差，不设守卫就会替别人应答
- `#组队结束` / `#组队解散` 必须排在 `#组队` 之前，否则会被 `^#组队(?:\s+(.+))?$` 吃掉
- `#路线` 与 `#路线开关` 是两条独立正则，不靠参数分支：`#路线` 的 `(.+)?` 会把 `开关` 当词条吞掉

### 更新别名（`#更新罗盘`）

- 实现在 `apps/update.js` + `modules/update/index.js`，**只转发**：造影子事件把 `msg` 换成 `#更新Compass-Plugin`，调框架 `update` 类的 `update()`
- 用 `Object.create(e)` 造影子事件，**不要直接改 `e.msg`**：改了之后同一条消息后面的插件看到的也是新消息，等于篡改事件
- 正则必须整串匹配（`/^#更新罗盘$/`）：不锚定会接走 `#更新罗盘 强制`，反而挡掉框架自己的强制更新
- 命令名默认不能以「更新」开头（MCSM-Plugin 的 accept 前缀会先接走）；`#更新罗盘` 是用户 2026-12-13 定的显式例外，装了 MCSM 的机器上要改回 `#罗盘更新`
- 优先级用 `UPDATE_PRIORITY = -201000`，**不能**跟模块命令共用 -200000：Atlas-Plugin 有一条 `^#(.+)$` 兜底规则（默认 10000），排在它后面就会「发出去没反应」
- 目录不是 git 仓库时抛 `ValidationError` 回人话（框架自己的 `getPlugin()` 查不到 `.git` 是静默 `return false`，用户看不到任何反馈）

## 配置

三层：`defSet/config.yaml`（锅巴模板）→ `config/config.yaml.example`（参考值）→ `components/config.js` 的 `DEFAULTS`（代码兜底）。

- 加配置项的**唯一路径**：`DEFAULTS` 加一行 → `FIELD_RANGES` 加范围（数值项）→ `defSet/config.yaml` 加 `${变量}` → `config/config.yaml.example` 加值 → `guoba/<模块>.js` 加 schema
- `test/config.test.mjs` 会核对这四处是否一致，漏一处就红
- 锅巴字段用点分路径（`coop.enabled`），模板变量用下划线（`coop_enabled`）

## 渲染

- 有 `e` 时走 `e.runtime.render(plugin, tpl, data, { retType: "base64" })`，**只有真拿到图才回图**
- **cron 里拿不到 `e`**：走 `components/render.js` 的 `renderDirect(tpl, data)`，它直接调框架的 `lib/puppeteer/puppeteer.js`，要求 `process.cwd()` 是 bot 根
- 图挂了回同源文本，**不重试**（重试会让群里出现两张图）
- 出图成功 `return true`，回退文本 `return false`
- 模板里**不能写 `{{* 注释 *}}`**（art-template 4.x 没有注释语法）
- 模板里引用本插件资源用 `{{pluginRes}}`，引用 miao 用 `{{miaoPath}}`；**不要用 `resPath`**，框架的 `dealTpl()` 会把它覆盖成 `./resources/`
- `renderScale` 由模板设置 zoom，禁止叠加 transform:scale
- `templateData(tpl, data)` 里业务数据**覆盖**公共默认值（`{ ...commonData(), ...data, sys }`）

### 路线模块的两条发图路径

路线模块有**两种图**，走两条不同的路：

| 图 | 生成方式 | 模板 |
| --- | --- | --- |
| 菜单图 + 五条总览图 | 模板链：`renderOrFallback()` → art-template → puppeteer | `route/menu.html`、`route/board.html` |
| 词条路线图（`#路线 <词条>`） | 直接 `globalThis.segment.image(...)`，**不过 puppeteer** | 无（已出好的 PNG） |

**0.6.0 起五条总览全部是 HTML 图**（`board.html` 一张模板吃五条，按 `group.kind` 分支画胶囊 / 表格 / 清单 / 链接），
`catalog.js` 的 `BOARDS` 里不再有 `images` 字段。`#锄地技巧收录整合` 正文仍在腾讯文档，图上标「内容整理中」。

静态图那条路的硬约束：

- 路径必须是 `"file://" + 绝对路径.replace(/\\/g, "/")`；**不能用 `pathToFileURL()`**，框架的 `Bot.Buffer()` 不解码百分号
- 图缺了回同源文本并 `return true`（命令已处理，返 false 会被 Atlas 的兜底规则接走）
- 图发送失败只记日志、回文本，**不重试**

## 数据

写入统一走 `components/json-file.js`：群级锁串行（10s 超时）、`*.tmp` → fsync → rename、坏文件改名 `*.broken-<时间戳>` 后重建。

抽卡的群档和个人预设读取启用 `throwOnReadError`。文件临时不可读或坏档无法改名时停止操作，避免把空档写回原文件。

- `withLock` 的**超时不会释放锁**：抢到锁的任务还在跑，提前放掉等于没锁。超时只让调用方拿到 `lock-timeout`
- 任务体抛错归 `task-failed` 并把原始错误带出来，业务层据此区分「真 bug」与「业务拒绝」
- `mutateCoop` 的任务体返回 `{ data, result }`，**只有 `result.changed` 为真才落盘**（只读操作不该产生文件）

## 定时任务

- `apps/coop.js` 挂每分钟的 `sweep`（到期收队 + 到点提醒）
- `apps/route.js` **不挂任务**：路线图与总览图都是静态内容，没有任何要按时算的东西
- cron 六段（秒在最前）
- **高频 cron 必须写 `log: false`**：框架 `startTask()` 默认按 `mark` 级打「开始处理 / 完成」，每分钟的任务会把控制台刷满。降级后失败仍由 `sweep()` 内部的 `log("error")` 记录
- 框架 `loader.js:570` 是 `await i.fnc()` **直接调用**：task 的 `fnc` **必须是函数**（`this.xxx.bind(this)`），写成方法名字符串会在真机抛 `i.fnc is not a function`。rule 的 `fnc` 才是字符串
- task 只能在 `super()` 之后赋值（构造参数里还拿不到 `this`）
- 框架 `startTask()` **不传 `e`**：task 的方法必须无参，发消息只能走 `globalThis.Bot.pickGroup(gid).sendMsg(...)`
- `sweep` 里逐群 try/catch，单群失败只记日志，不能因为一个坏文件停掉整轮
- 「先置标记再发送」：宁可丢一条提醒，也不要每分钟刷屏

## 测试

```bash
node test/run.mjs
```

- 每个套件的第一条 import 必须是 `./env.mjs`
- 临时产物只写 `test/.test-tmp/`，跑套件不许在仓库里留下 `config/config.yaml` 或 `data/` 下的文件
- 新增回归前，先临时还原被修的代码确认它会转红，再恢复
- **`modules/route/index.js` 要动态 import**：它 import 了 `components/base.js`，后者在模块求值时就抓 `globalThis.plugin`。套件必须先 `installFrameworkStubs()` 再 `await import(...)`，否则报「找不到框架的 plugin 基类」
- **套件要能在两种目录里跑出同样结果**：独立 checkout（`<工作目录>`，没有兄弟插件）与部署目录（`<bot根>/plugins/Compass-Plugin`，旁边就是真实 miao）。凡是会 `import("../../miao-plugin/...")` 的代码，必须把加载器做成可注入（见 `gameNameOf` 的 `loadPlayer`），否则在部署目录会真的把 miao 加载进来 —— 断言可能全过，但进程不退出（miao 的模块持有句柄），表现为「套件超时被杀」
- **`yaml` / `art-template` 由宿主提供，插件目录不声明依赖**：`components/config.js`、`guoba/index.js` 与两个套件直接 `import`，在 bot 里靠 bot 根解析；独立 checkout 与 CI 靠 `npm install --no-save` 临时装（不写 `package.json`、不生成锁文件）。**改 CI 时别删掉装依赖那一步**，否则 4 个套件会在 import 阶段 `ERR_MODULE_NOT_FOUND`
- 十连页（`resources/gacha/ten.html` + `ten.css`）**不套主题版式**：素材与配色照搬原版，四项主题版式断言对它豁免
- **`ui-baseline` 变红先当「需要复核」**：它锁定本地主题与 Meta 上游两份 CSS 的摘要（统一 LF），任一端改版都会红，不代表本插件出错
- `ci/profile.mjs` 与 `test/e2e/` 是给外部 `Yunzai-Plugin-CI` 的预留：`node test/run.mjs` 与仓库 CI 都不执行它们，别把它们当成回归门禁
- 细节见 `test/README.md`
