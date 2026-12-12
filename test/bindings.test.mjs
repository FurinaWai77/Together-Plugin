/**
 * 三段信息（设计文档 §14 的 `bindings` / D6）
 *
 * 群昵称 / UID / 游戏昵称，三段都只用于渲染，取不到必须降级而不是抛错（§13）。
 * 这一套验的就是「降级路径」：
 * - 群昵称：名片 → 昵称 → `QQ 尾号`
 * - UID：先读 redis 的两套键；没有就回退 Axiu 的 stoken 绑定表（仍是**只读本地文件，不联网**）
 * - 游戏昵称：miao 不在场返回空串；有 UID 没昵称时给「昵称未获取」
 * - 头像：只认 `https?://`，失败也缓存（避免每次渲染都等满超时）
 */
import "./env.mjs"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  avatarUrlOf,
  bindingOf,
  bindingsOf,
  clearBindingsCache,
  gameNameOf,
  groupNickname,
  parseStokenAccounts,
  stokenUidOf,
  uidOf,
} from "../components/bindings.js"
import { createChecker, must, same } from "./_helper.mjs"

const { check, finish } = createChecker("三段信息")

const NOW = 1_800_000_000_000
const GID = "100000001"
const QQ = "200000002"

/** 造一个「群里能查到成员」的假事件 */
function fakeEvent({ card = "", nickname = "", avatar = null, pickFails = false } = {}) {
  return {
    group_id: GID,
    user_id: "300000003",
    group: {
      pickMember: async () => {
        if (pickFails) throw new Error("适配器炸了")
        return {
          card,
          nickname,
          getAvatarUrl: async () => {
            if (avatar instanceof Error) throw avatar
            return avatar
          },
        }
      },
    },
  }
}

/** 换一个 redis 桩，返回还原函数 */
function withRedis(client) {
  const before = globalThis.redis
  globalThis.redis = client
  return () => {
    globalThis.redis = before
  }
}

check("群昵称：优先用群名片", async () => {
  clearBindingsCache()
  const e = fakeEvent({ card: "样本甲", nickname: "真名" })
  same(await groupNickname(e, QQ, { now: NOW }), "样本甲")
})

check("群昵称：没名片就用昵称", async () => {
  clearBindingsCache()
  const e = fakeEvent({ card: "", nickname: "真名" })
  same(await groupNickname(e, QQ, { now: NOW }), "真名")
})

check("群昵称：都取不到回落 `QQ 尾号`", async () => {
  clearBindingsCache()
  const e = fakeEvent({ card: "", nickname: "" })
  same(await groupNickname(e, QQ, { now: NOW }), "QQ 0002")
})

check("群昵称：pickMember 抛错也回落，不冒泡", async () => {
  clearBindingsCache()
  const e = fakeEvent({ pickFails: true })
  same(await groupNickname(e, QQ, { now: NOW }), "QQ 0002")
})

check("群昵称：发消息的人优先用 sender 上的名片（省一次成员查询）", async () => {
  clearBindingsCache()
  const e = {
    group_id: GID,
    user_id: QQ,
    sender: { card: "自己的名片", nickname: "自己的昵称" },
    group: { pickMember: async () => ({ card: "不该被用到" }) },
  }
  same(await groupNickname(e, QQ, { now: NOW }), "自己的名片")
})

check("群昵称：缓存命中后不再查成员表", async () => {
  clearBindingsCache()
  let calls = 0
  const e = {
    group_id: GID,
    user_id: "300000003",
    group: {
      pickMember: async () => {
        calls += 1
        return { card: "样本甲" }
      },
    },
  }
  await groupNickname(e, QQ, { now: NOW })
  await groupNickname(e, QQ, { now: NOW + 1000 })
  same(calls, 1, "第二次应走缓存")
})

check("群昵称：缓存过期后重新查", async () => {
  clearBindingsCache()
  let calls = 0
  const e = {
    group_id: GID,
    user_id: "300000003",
    group: {
      pickMember: async () => {
        calls += 1
        return { card: "样本甲" }
      },
    },
  }
  await groupNickname(e, QQ, { now: NOW })
  await groupNickname(e, QQ, { now: NOW + 11 * 60 * 1000 })
  same(calls, 2, "10 分钟后应重查")
})

await check("UID：读 `Yz:genshin:mys:qq-uid` 这套键", async () => {
  const restore = withRedis({ get: async key => (key === `Yz:genshin:mys:qq-uid:${QQ}` ? "123456789" : null) })
  try {
    same(await uidOf(QQ), "123456789")
  } finally {
    restore()
  }
})

await check("UID：第一套键没有时回退 `genshin:id-uid`", async () => {
  const restore = withRedis({ get: async key => (key === `genshin:id-uid:${QQ}` ? "987654321" : null) })
  try {
    same(await uidOf(QQ), "987654321")
  } finally {
    restore()
  }
})

await check("UID：没有 redis 时返回空串，不抛错", async () => {
  const restore = withRedis(undefined)
  try {
    same(await uidOf(QQ), "")
  } finally {
    restore()
  }
})

await check("UID：redis.get 抛错时返回空串，只记 warn", async () => {
  const restore = withRedis({
    get: async () => {
      throw new Error("redis 掉线了")
    },
  })
  try {
    same(await uidOf(QQ), "")
  } finally {
    restore()
  }
})

await check("UID：空 QQ 直接返回空串，不碰 redis", async () => {
  let called = false
  const restore = withRedis({
    get: async () => {
      called = true
      return "123"
    },
  })
  try {
    same(await uidOf(""), "")
    same(called, false)
  } finally {
    restore()
  }
})

check("stokenUidOf：从 Axiu 的绑定表里挑出原神账号，跳过星铁", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "compass-stoken-"))
  const player = path.join(dir, "gs")
  fs.mkdirSync(player)
  /** 一个 QQ 同时绑了星铁（prod_ 区）与原神（天空岛） */
  fs.writeFileSync(
    path.join(dir, "100000001.yaml"),
    '"103945647":\n  region: prod_gf_cn\n  region_name: 星穹列车\n"240247315":\n  region: cn_gf01\n  region_name: 天空岛\n',
    "utf8",
  )
  /** 只有星铁账号的 QQ */
  fs.writeFileSync(path.join(dir, "100000002.yaml"), '"109197338":\n  region: prod_gf_cn\n  region_name: 星穹列车\n', "utf8")
  /** 有 genshin 资料缓存的账号优先 */
  fs.writeFileSync(
    path.join(dir, "100000003.yaml"),
    '"109197339":\n  region: cn_gf01\n  region_name: 天空岛\n"181649351":\n  region: cn_gf01\n  region_name: 天空岛\n',
    "utf8",
  )
  fs.writeFileSync(path.join(player, "181649351.json"), JSON.stringify({ uid: "181649351", name: "样本" }), "utf8")

  same(stokenUidOf("100000001", { stokenDir: dir, playerDir: player }), "240247315", "应挑出原神账号")
  same(stokenUidOf("100000002", { stokenDir: dir, playerDir: player }), "", "只有星铁时应返回空串")
  same(stokenUidOf("100000003", { stokenDir: dir, playerDir: player }), "181649351", "有资料缓存的账号优先")
  same(stokenUidOf("100000004", { stokenDir: dir, playerDir: player }), "", "未绑定返回空串")
  same(stokenUidOf("100000001", { stokenDir: dir, playerDir: path.join(dir, "不存在") }), "240247315", "缓存目录不在时靠 region 也能判断")

  fs.rmSync(dir, { recursive: true, force: true })
})

check("parseStokenAccounts：只认顶格 UID 与缩进字段", () => {
  const accounts = parseStokenAccounts('"103945647":\n  stuid: "336625636"\n  region: prod_gf_cn\n  region_name: 星穹列车\n"240247315":\n  region: cn_gf01\n  region_name: 天空岛\n')
  same(accounts.map(a => a.uid), ["103945647", "240247315"])
  same(accounts[1].region, "cn_gf01")
  same(accounts[1].regionName, "天空岛")
  same(parseStokenAccounts(""), [])
})

await check("游戏昵称：miao 不在场返回空串（软依赖 D8）", async () => {
  clearBindingsCache()
  /** 注入一个必失败的加载器，结果与磁盘上有没有 miao-plugin 无关 */
  const loadPlayer = () => Promise.reject(new Error("miao 不在场"))
  same(await gameNameOf("123456789", { now: NOW, loadPlayer }), "")
})

await check("游戏昵称：miao 在场时取到面板昵称", async () => {
  clearBindingsCache()
  const loadPlayer = async () => ({ default: class { constructor(uid) { this.name = `旅行者${uid.slice(-3)}` } } })
  same(await gameNameOf("123456789", { now: NOW, loadPlayer }), "旅行者789")
})

await check("游戏昵称：Player 构造抛错也返回空串", async () => {
  clearBindingsCache()
  const loadPlayer = async () => ({
    default: class {
      constructor() {
        throw new Error("面板数据坏了")
      }
    },
  })
  same(await gameNameOf("123456789", { now: NOW, loadPlayer }), "")
})

await check("游戏昵称：5 分钟内走缓存，不重复加载", async () => {
  clearBindingsCache()
  let calls = 0
  const loadPlayer = async () => {
    calls += 1
    return { default: class { constructor() { this.name = "旅行者" } } }
  }
  await gameNameOf("123456789", { now: NOW, loadPlayer })
  await gameNameOf("123456789", { now: NOW + 60_000, loadPlayer })
  same(calls, 1, "5 分钟内不该重复加载")
})

await check("游戏昵称：空 UID 直接返回空串，不做 import", async () => {
  same(await gameNameOf("", { now: NOW }), "")
})

await check("头像：只认 https?:// 开头的 URL", async () => {
  clearBindingsCache()
  const ok = fakeEvent({ avatar: "https://q.qlogo.cn/g?b=qq&nk=200000002" })
  same(await avatarUrlOf(ok, QQ, { now: NOW }), "https://q.qlogo.cn/g?b=qq&nk=200000002")

  clearBindingsCache()
  const bad = fakeEvent({ avatar: "data:image/png;base64,xxx" })
  same(await avatarUrlOf(bad, QQ, { now: NOW }), "", "非 http(s) 一律当取不到")
})

await check("头像：接口挂住时按时超时，返回空串而不是拖住出图", async () => {
  clearBindingsCache()
  /** 永远不 resolve 的 pickMember：只有超时机制能让它返回 */
  const hang = { group: { pickMember: () => new Promise(() => {}) }, group_id: "100000001" }
  const started = Date.now()
  same(await avatarUrlOf(hang, QQ, { now: NOW, timeoutMs: 20 }), "", "挂住时应返回空串")
  must(Date.now() - started < 1000, "超时后应立刻返回，不该等默认 5 秒")
})

await check("头像：取不到返回空串，不抛错", async () => {
  clearBindingsCache()
  same(await avatarUrlOf(fakeEvent({ avatar: null }), QQ, { now: NOW }), "")
  same(await avatarUrlOf(fakeEvent({ avatar: new Error("超时") }), QQ, { now: NOW }), "")
})

await check("头像：失败也缓存，下次不再等超时", async () => {
  clearBindingsCache()
  let calls = 0
  const e = {
    group_id: GID,
    group: {
      pickMember: () => ({
        getAvatarUrl: async () => {
          calls += 1
          throw new Error("超时")
        },
      }),
    },
  }
  await avatarUrlOf(e, QQ, { now: NOW })
  await avatarUrlOf(e, QQ, { now: NOW + 1000 })
  same(calls, 1, "失败结果也该缓存")
})

check("bindingOf：三段齐活时给完整结构", async () => {
  clearBindingsCache()
  const restore = withRedis({ get: async () => "123456789" })
  try {
    const e = fakeEvent({ card: "样本甲", avatar: "https://example.com/a.png" })
    const loadPlayer = async () => ({ default: class { constructor() { this.name = "旅行者" } } })
    const info = await bindingOf(e, QQ, { now: NOW, loadPlayer })
    same(info.qq, QQ)
    same(info.nickname, "样本甲")
    same(info.uid, "123456789")
    same(info.uidText, "123456789")
    same(info.avatar, "https://example.com/a.png")
    same(info.gameName, "旅行者")
    same(info.nameText, "旅行者")
  } finally {
    restore()
  }
})

check("bindingOf：有 UID 但取不到游戏昵称时给「昵称未获取」", async () => {
  clearBindingsCache()
  const restore = withRedis({ get: async () => "123456789" })
  try {
    const loadPlayer = () => Promise.reject(new Error("miao 不在场"))
    const info = await bindingOf(fakeEvent({ card: "样本甲" }), QQ, { now: NOW, loadPlayer })
    same(info.gameName, "")
    same(info.nameText, "昵称未获取")
  } finally {
    restore()
  }
})

check("bindingOf：没绑 UID 时 uidText 是「未绑定」，nameText 留空", async () => {
  clearBindingsCache()
  const restore = withRedis(undefined)
  try {
    const info = await bindingOf(fakeEvent({ card: "样本甲" }), QQ, { now: NOW })
    same(info.uid, "")
    same(info.uidText, "未绑定")
    same(info.nameText, "", "没 UID 就不该显示「昵称未获取」")
  } finally {
    restore()
  }
})

check("bindingOf：showUid=false 时不展示 UID（私聊 / 截图分享用）", async () => {
  clearBindingsCache()
  const restore = withRedis({ get: async () => "123456789" })
  try {
    const loadPlayer = () => Promise.reject(new Error("本用例不关心游戏昵称"))
    const info = await bindingOf(fakeEvent({ card: "样本甲" }), QQ, { now: NOW, showUid: false, loadPlayer })
    same(info.uid, "123456789", "数据还在")
    same(info.uidText, "", "只是不展示")
  } finally {
    restore()
  }
})

check("bindingsOf：去重后并发取，单个失败不影响其它人", async () => {
  clearBindingsCache()
  const e = {
    group_id: GID,
    group: {
      pickMember: async qq => {
        if (String(qq) === "200000009") throw new Error("这个人查不到")
        return { card: `成员${String(qq).slice(-1)}`, getAvatarUrl: async () => "" }
      },
    },
  }
  /** 这一批没有 UID（redis 桩未设），走不到 gameNameOf，但仍显式注入以免环境差异 */
  const out = await bindingsOf(e, [QQ, "200000003", QQ, "200000009", ""], { now: NOW, loadPlayer: () => Promise.reject(new Error("无关")) })
  same(Object.keys(out).length, 3, "去重 + 过滤空值后剩 3 个人")
  same(out[QQ].nickname, "成员2")
  same(out["200000009"].nickname, "QQ 0009", "查不到的人回落，不拖垮整批")
})

check("clearBindingsCache：清完之后重新查", async () => {
  clearBindingsCache()
  let calls = 0
  const e = {
    group_id: GID,
    user_id: "300000003",
    group: {
      pickMember: async () => {
        calls += 1
        return { card: "样本甲" }
      },
    },
  }
  await groupNickname(e, QQ, { now: NOW })
  clearBindingsCache()
  await groupNickname(e, QQ, { now: NOW })
  same(calls, 2)
})

await finish()
