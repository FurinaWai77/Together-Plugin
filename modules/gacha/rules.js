/**
 * 抽卡的版本数据（**唯一的数值来源**）
 *
 * 口径见 `docs/模块-抽卡设计.md` §五：
 *   - 每个版本一条：天数、各项原石、星尘可换抽数
 *   - 首充按档位写死，双倍额外 = 该档原石数
 *   - 激励两轨的档位表（累计天数 → 原石）
 *
 * 游戏版本更新时**只改这张表**：加一条版本、改几个数，逻辑不用动。
 * 当前只收录到 7.3 —— 版本列也不会越过表里最后一个版本。
 */

/** 版本列的上限（`#攒抽设置 跨度` 只能在这个范围内调） */
export const MAX_SPAN = 3

/** 版本列默认跨度 */
export const DEFAULT_SPAN = 3

/**
 * 各版本收入
 *
 * 口径：
 * - `每日 / 月卡` 是「每天多少原石」，按天折算
 * - `活动 / 深渊 / 剧诗 / 危战 / 补偿 / 前瞻` 都是「本版本合计」，`深渊期数` 这类是次数
 * - `星尘` 是本版本内可兑换的**抽数**（每月 5 抽，按一次商店刷新计）
 */
export const VERSIONS = {
  "7.2": {
    days: 42,
    每日: 60,
    月卡: 90,
    纪行: 120,
    活动: 3600,
    深渊: 800,
    深渊期数: 3,
    剧诗: 800,
    剧诗期数: 1,
    危战: 1350,
    补偿: 600,
    前瞻: 300,
    星尘: 5,
  },
  "7.3": {
    days: 42,
    每日: 60,
    月卡: 90,
    纪行: 120,
    活动: 3600,
    深渊: 800,
    深渊期数: 3,
    剧诗: 800,
    剧诗期数: 1,
    危战: 1350,
    补偿: 600,
    前瞻: 300,
    星尘: 5,
  },
}

/** 版本列顺序（也是「当前只算到 7.3」的依据） */
export const VERSION_ORDER = Object.keys(VERSIONS)

/** 最新的数据版本：图上标这一行 */
export const DATA_VERSION = VERSION_ORDER[VERSION_ORDER.length - 1]

/**
 * 首充双倍档位
 *
 * `extra` 是双倍带来的**额外**原石（等于档位本身的面额），六档合计 13,080。
 * 用户已氪的档位从总额里扣掉，周年庆时用 `#攒抽设置 首充 重置` 清空。
 */
export const FIRST_CHARGE = [
  { amount: 60, extra: 60 },
  { amount: 300, extra: 300 },
  { amount: 980, extra: 980 },
  { amount: 1980, extra: 1980 },
  { amount: 3280, extra: 3280 },
  { amount: 6480, extra: 6480 },
]

/** 首充全档额外原石（未扣任何已氪档位时） */
export const FIRST_CHARGE_TOTAL = FIRST_CHARGE.reduce((sum, item) => sum + item.extra, 0)

/**
 * 激励两轨（累计天数 → 原石）
 *
 * 数据来自活动页：两个自然日任务看板，档位一般不变，但**不写死在逻辑里**，
 * 换活动时改这张表即可。累计天数取「已达成」的最大档，不是逐天累加。
 */
export const INCENTIVE = {
  看播: [
    { days: 1, gems: 50 },
    { days: 5, gems: 50 },
    { days: 10, gems: 100 },
    { days: 20, gems: 100 },
    { days: 30, gems: 200 },
    { days: 40, gems: 200 },
  ],
  直播: [
    { days: 1, gems: 200 },
    { days: 5, gems: 600 },
    { days: 10, gems: 1000 },
    { days: 20, gems: 1000 },
    { days: 30, gems: 1000 },
    { days: 40, gems: 1000 },
  ],
}

/** 激励天数上限（表里最大档） */
export const MAX_INCENTIVE_DAYS = 40