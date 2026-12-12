/**
 * 统一日志出口
 *
 * bot 进程里有框架注入的全局 `logger`，套件里没有；两边都要能打日志，
 * 所以这里只做一层转发，不自己实现分级与落盘。
 */
const LEVELS = new Set(["info", "warn", "error", "mark", "debug"])

export const LOG_TAG = "[Compass]"

export const log = (level, ...args) => {
  const name = LEVELS.has(level) ? level : "info"
  const fn = globalThis.logger?.[name]
  if (typeof fn === "function") return fn.call(globalThis.logger, ...args)
  /** mark / debug 在 console 上没有同名方法，退到 log */
  const fallback = name === "info" || name === "mark" || name === "debug" ? "log" : name
  console[fallback](...args)
}
