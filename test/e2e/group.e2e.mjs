import assert from "node:assert/strict"
import { setTimeout as wait } from "node:timers/promises"

export const meta = { name: "联机、路线与消息归属", timeout: 90000 }

export default async function ({ peer, framework }) {
  const group = "200000001", a = "10000003", b = "10000004"
  const image = reply => reply.segments.some(segment => segment.type === "image")
  assert.doesNotMatch(framework.logs(), /插件加载错误|载入插件错误/, "先处理插件加载失败")
  const start = peer.messages.length
  async function request(user, text, match) {
    await peer.sendGroupMessage({ group, user, text })
    return peer.expectGroupReply({ group, match })
  }
  await request(a, "#联机帮助", image)
  const created = await request(a, "#组队 周本", /已开队 #\d+「周本」/)
  const id = created.text.match(/#(\d+)/)[1]
  await request(b, "#上车 " + id, /已上 #\d+「周本」（2\/4）/)
  await request(a, "#组队", image)
  await request(a, "#下车 " + id, /车头顺延/)
  await request(b, "#下车 " + id, /已自动解散/)
  await request(a, "#路线", /请指定要查询的路线/)
  await request(b, "#路线 霓裳花", image)
  await request(a, "#萌新锄地指南", image)
  await peer.sendGroupMessage({
    group, user: b,
    segments: [{ type: "at", data: { qq: "10000005" } }, { type: "text", data: { text: "#组队" } }],
  })
  await wait(2000)
  assert.match(framework.logs(), /#萌新锄地指南.*Compass-Plugin\(routeStarter\)/, "检查指南的处理插件")
  const replies = peer.messages.slice(start).filter(r => String(r.group_id) === group)
  assert.equal(replies.length, 9, "九个请求各一次回复，@ 其他机器人时应静默")
}
