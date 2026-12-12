/**
 * 套件环境隔离：**必须是每个测试文件的第一条 import**
 *
 * 原因：`components/config.js` 在模块求值时就 `loadConfig()` 并导出 `config` 快照，
 * ESM 的静态 import 又先于文件顶层代码执行 —— 先 import 再设环境变量是来不及的。
 * 所以把「设环境变量 + 重载配置」收进一个模块，让 import 顺序替我们保证时序。
 *
 * 落点全在 `test/.test-tmp/` 下，跑完不删：出问题时要能翻现场。
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const here = import.meta.dirname
const pluginRoot = path.resolve(here, "..")

/** 本次进程的临时根目录（套件名 + 时间戳，互不干扰） */
const base = path.join(here, ".test-tmp")
fs.mkdirSync(base, { recursive: true })
const dir = fs.mkdtempSync(path.join(base, "env-"))

/** 一份「参考配置」的临时副本：绝不改仓库里的 config/config.yaml.example */
const configFile = path.join(dir, "config.yaml")
const example = path.join(pluginRoot, "config", "config.yaml.example")
if (fs.existsSync(example)) fs.copyFileSync(example, configFile)

process.env.COMPASS_TEST_PATHS = "1"
process.env.COMPASS_CONFIG = configFile
process.env.COMPASS_DATA_DIR = path.join(dir, "data")

export const env = {
  dir,
  configFile,
  dataDir: path.join(dir, "data"),
  /** 这个套件的临时文件随便放这里 */
  file: name => path.join(dir, name),
  /** 子目录（不存在就建） */
  sub: name => {
    const p = path.join(dir, name)
    fs.mkdirSync(p, { recursive: true })
    return p
  },
}

/** 隔离自检：路径没落进临时目录就直接炸，避免套件写脏仓库 */
const check = (label, actual, expected) => {
  if (path.resolve(actual) !== path.resolve(expected)) throw new Error(`隔离失败：${label} 指向 ${actual}，应为 ${expected}`)
}
check("COMPASS_CONFIG", process.env.COMPASS_CONFIG, configFile)
check("COMPASS_DATA_DIR", process.env.COMPASS_DATA_DIR, env.dataDir)

export { os, pluginRoot }
