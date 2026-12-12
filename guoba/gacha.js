import { FIELD_RANGES } from "../components/config.js"

const range = field => FIELD_RANGES[field] ?? {}

/** 锅巴 schema：抽卡 */
export function getSchema() {
  return [
    { label: "抽卡", component: "SOFT_GROUP_BEGIN" },
    {
      field: "gacha.enabled",
      label: "启用抽卡",
      bottomHelpMessage: "关掉后 #粉球 / #攒抽 / #抽卡概率 / #十连 都不响应",
      component: "Switch",
    },
    {
      field: "gacha.simDaily",
      label: "每人每天十连次数",
      bottomHelpMessage: "三种池共用这个次数；填 0 表示不限",
      component: "InputNumber",
      componentProps: { ...range("gacha.simDaily"), placeholder: "1" },
    },
  ]
}
