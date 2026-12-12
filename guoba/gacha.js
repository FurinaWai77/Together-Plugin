/** 锅巴 schema：抽卡 */
export function getSchema() {
  return [
    { label: "抽卡", component: "SOFT_GROUP_BEGIN" },
    {
      field: "gacha.enabled",
      label: "启用抽卡",
      bottomHelpMessage: "关掉后 #粉球 / #清空粉球 / #我的粉球 都不响应；攒抽与概率随后续版本接进来",
      component: "Switch",
    },
  ]
}
