/** 评审用的命令和发送协议样例，不对运行中的机器人注册规则。 */
import { ten } from "../modules/gacha/model.js"

export function classify(msg, enabled) {
  if (!enabled) return false
  if (/^#十连(?:角色|武器)?[12]?$/.test(msg)) return "ten"
  if (/^#攒抽设置(?:\s+.*)?$/.test(msg)) return "攒抽设置"
  if (/^#攒抽(?:\s+.*)?$/.test(msg)) return "攒抽"
  // 缺参数的概率查询已命中，按设计静默处理。
  if (/^#抽卡概率\s*$/.test(msg)) return true
  if (/^#抽卡概率\s+\S/.test(msg)) return "抽卡概率"
  return false
}

const pending = new Set()
export async function requestTen(account, sendImage, random) {
  if (pending.has(account.key) || !account.remaining) return false
  pending.add(account.key)
  try {
    const { draws, next } = ten(account.state, random)
    if (!await sendImage(draws)) return false
    account.state = next
    account.remaining--
    return true
  } finally {
    pending.delete(account.key)
  }
}
