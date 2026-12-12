/**
 * 联机模块的业务编排
 *
 * 这一层只做「读事件 → 取配置 → 调状态机 → 落盘 → 回执」，
 * 状态规则在 `state.js`（纯函数）、持久化在 `store.js`、文案在 `text.js`。
 * `apps/coop.js` 里每个 rule 只是转发到这里。
 */
import { ValidationError } from "../../components/base.js"
import { bindingsOf } from "../../components/bindings.js"
import { config } from "../../components/config.js"
import { log } from "../../components/logger.js"
import { renderOrFallback, TPL } from "../../components/render.js"
import { parseCoopArg } from "../../components/time.js"
import { LOCK_TIMEOUT_TEXT, NEED_OWNER_OR_ADMIN } from "./constants.js"
import { createTeam, dissolveTeam, expireTeams, finishTeam, joinTeam, leaveTeam, soleActiveTeam, sweepReminders, sweepStarts, teamOfMember } from "./state.js"
import { listGroups, mutateCoop, readCoop } from "./store.js"
import { boardText, createdText, dissolvedText, expiredText, finishedText, joinedText, leftText, remindText, startText } from "./text.js"
import { boardData, hasTeams } from "./view.js"

/** 当前配置里的联机段（每次现读，热重载才生效） */
const coopCfg = () => config?.coop ?? {}

/** 群号，私聊直接拒绝（本模块只在群里工作） */
function needGroup(ctx) {
  const gid = ctx.groupId
  if (!gid) throw new ValidationError("该命令仅支持在群聊中使用。")
  return gid
}

/** 群名：事件里带就用，不带就笼统叫「本群」 */
const groupNameOf = e => String(e?.group_name ?? e?.group?.name ?? "").trim() || "本群"

/** 是否有权管这一队：主人 / 群主 / 管理员 / 队长本人 */
function canManage(e, team) {
  if (e?.isMaster) return true
  if (e?.member?.is_owner || e?.member?.is_admin) return true
  return String(team?.owner ?? "") === String(e?.user_id ?? "")
}

/** 编号参数：`"3"` → 3，空 → null */
const idOf = raw => {
  const text = String(raw ?? "").trim()
  return text ? Number(text) : null
}

/**
 * 跑一次读改写
 *
 * 锁超时（10s）是**用户可见**的失败，转成 ValidationError 由 `safe()` 回一句话；
 * 业务拒绝（`result.ok=false`）同理，`reason` 本身就是给用户看的那句话。
 * 任务体自己抛的错**原样抛出**：那是真 bug，该进 error 日志，不该伪装成「稍后再试」。
 */
async function run(gid, action) {
  const res = await mutateCoop(gid, action)
  if (!res.ok) {
    if (res.reason === "task-failed") throw res.error
    throw new ValidationError(LOCK_TIMEOUT_TEXT)
  }
  const { data, result } = res.value
  if (!result.ok) throw new ValidationError(result.reason || "没做成，再试一次？")
  return { data, result }
}

/**
 * 找要操作的队
 *
 * 带编号就按编号；不带编号时用「自己所在的队」，再退到「唯一一队」——
 * 群里只有一车时让用户还得敲编号是没必要的（§7.3 的上车口径保持一致）。
 */
function pickTeam(data, qq, id) {
  if (id !== null) return { team: data.teams.find(t => Number(t.id) === id) ?? null, byId: true }
  return { team: teamOfMember(data, qq) ?? soleActiveTeam(data), byId: false }
}

/** `#组队`（不带参数）：列表图 */
export async function showBoard(ctx, e) {
  const gid = needGroup(ctx)
  const data = readCoop(gid)
  const cfg = coopCfg()
  const qqs = [...new Set((data.teams ?? []).flatMap(t => (t.members ?? []).map(m => String(m.qq))))]
  const bindings = qqs.length ? await bindingsOf(e, qqs, { showUid: Boolean(cfg.showUid) }) : {}

  return renderOrFallback(
    ctx,
    e,
    TPL.coop,
    () => boardData(data, { groupName: groupNameOf(e), bindings, showUid: Boolean(cfg.showUid) }),
    boardText(boardData(data, { groupName: groupNameOf(e), bindings, showUid: Boolean(cfg.showUid) })),
  )
}

/** `#组队 <目标> [时间]`：建队 */
export async function createFromArg(ctx, e, arg) {
  const gid = needGroup(ctx)
  const cfg = coopCfg()
  const qq = ctx.userId
  const now = Date.now()

  const parsed = parseCoopArg(arg, {
    now,
    goalMaxLength: Number(cfg.goalMaxLength) || 12,
    scheduleMaxDays: Number(cfg.scheduleMaxDays) || 7,
  })
  if (parsed.error) throw new ValidationError(parsed.error)

  const { result } = await run(gid, data =>
    createTeam(data, {
      qq,
      goal: parsed.goal,
      kind: parsed.kind,
      startAt: parsed.startAt,
      now,
      capacity: Number(cfg.capacity) || 4,
      ttlMinutes: Number(cfg.ttlMinutes) || 120,
      maxTeams: Number(cfg.maxTeams) || 5,
    }),
  )

  return ctx.reply(createdText(result.team, { now }))
}

/** `#上车 [编号]` */
export async function join(ctx, e, raw) {
  const gid = needGroup(ctx)
  const now = Date.now()
  const { result } = await run(gid, data => joinTeam(data, { qq: ctx.userId, id: idOf(raw), now }))
  return ctx.reply(joinedText(result.team, { now }))
}

/** `#下车 [编号]` */
export async function leave(ctx, e, raw) {
  const gid = needGroup(ctx)
  const now = Date.now()
  const { result } = await run(gid, data => leaveTeam(data, { qq: ctx.userId, id: idOf(raw), now }))
  if (result.autoDissolved) return ctx.reply(leftText(result.team, { autoDissolved: true }))
  return ctx.reply(leftText(result.team, { ownerMoved: result.ownerMoved }))
}

/** `#组队结束 [编号]` */
export async function finish(ctx, e, raw) {
  const gid = needGroup(ctx)
  const now = Date.now()
  const qq = ctx.userId
  const id = idOf(raw)

  const { result } = await run(gid, data => {
    const { team } = pickTeam(data, qq, id)
    if (!team) {
      return {
        data,
        result: {
          ok: false,
          changed: false,
          reason: id === null ? "你不在任何队伍里，请带上编号：#组队结束 1" : `未找到 #${id} 这一队。`,
        },
      }
    }
    return finishTeam(data, { qq, id: team.id, now, allow: canManage(e, team) })
  })

  return ctx.reply(finishedText(result.team, result.members))
}

/** `#组队解散 [编号]` */
export async function dissolve(ctx, e, raw) {
  const gid = needGroup(ctx)
  const now = Date.now()
  const qq = ctx.userId
  const id = idOf(raw)

  const { result } = await run(gid, data => {
    const { team } = pickTeam(data, qq, id)
    if (!team) {
      return {
        data,
        result: {
          ok: false,
          changed: false,
          reason: id === null ? "你不在任何队伍里，请带上编号：#组队解散 1" : `未找到 #${id} 这一队。`,
        },
      }
    }
    return dissolveTeam(data, { qq, id: team.id, now, allow: canManage(e, team) })
  })

  return ctx.reply(dissolvedText(result.team, result.members))
}

/**
 * 定时扫描（cron 每分钟）
 *
 * 顺序有讲究：**先过期再提醒** —— 一队如果这分钟正好过期，
 * 不该再收到「该出发了」。
 *
 * 发消息走 `Bot.pickGroup(gid).sendMsg`：cron 的 fnc 拿不到 `e`（框架 `startTask` 不传），
 * 所以这里不能碰 `this.e`。
 */
export async function sweep() {
  const Bot = globalThis.Bot
  const cfg = coopCfg()
  const now = Date.now()
  const groups = await listGroups()
  if (!groups.length) return { groups: 0, notices: 0 }

  let notices = 0
  for (const gid of groups) {
    try {
      const sent = await scanGroup(gid, { now, cfg, Bot })
      notices += sent
    } catch (err) {
      log("error", `[Compass][coop] 扫描群 ${gid} 失败：${String(err?.message ?? err)}`)
    }
  }
  return { groups: groups.length, notices }
}

/** 扫一个群：过期 → 提醒 → 到点，返回发出的消息条数 */
async function scanGroup(gid, { now, cfg, Bot }) {
  const send = text => {
    if (!Bot?.pickGroup) return false
    Bot.pickGroup(gid).sendMsg(text).catch(err => {
      log("error", `[Compass][coop] 向群 ${gid} 发提醒失败：${String(err?.message ?? err)}`)
    })
    return true
  }

  const { result } = await run(gid, data => {
    const expired = expireTeams(data, { now })
    const remind = sweepReminders(data, { now, remindBeforeMinutes: Number(cfg.remindBeforeMinutes) || 0 })
    const starts = sweepStarts(data, { now, notifyAtStart: cfg.notifyAtStart !== false })

    return {
      data: expired.data,
      result: {
        ok: true,
        changed: expired.result.changed || remind.result.changed || starts.result.changed,
        expired: expired.result.expired,
        notices: [...remind.result.notices, ...starts.result.notices],
      },
    }
  })

  let count = 0
  for (const team of result.expired) if (send(expiredText(team, (team.members ?? []).length))) count++
  for (const notice of result.notices) {
    const text = notice.kind === "remind" ? remindText(notice.team, notice.minutes) : startText(notice.team)
    if (send(text)) count++
  }
  return count
}

export { hasTeams, NEED_OWNER_OR_ADMIN }
