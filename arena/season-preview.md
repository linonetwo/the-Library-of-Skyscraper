# 在同一拍比较线上规则与 TS 草稿

向 `POST /api/seasons/{id}/scripts/preview` 提交与[正式发布](season-script.md)
相同的项目和本队 Bearer。响应示例节选：

```json
{
  "tick": 83,
  "active": { "preset": "expand", "orders": { "p1-guard": { "type": "move", "target": "pcg:4:1" } } },
  "draft": { "sourceHash": "…", "error": null, "memoryBytes": 12,
    "orders": { "p1-guard": { "type": "wait" } } }
}
```

`active` 是运行中的预制或 TS，`draft` 是此次提交。在同一份可见快照上各执行一次，
每名存活成员只显示最终选中的指令。`move` 以房间为目标，`attack` 以角色为目标，
`study` 的目标为 `[房间, 科技]`。敌方同期的决定、伤害和库存竞争在正式结算后查战报。

草稿换了源码则从空记忆开始，哈希相同沿用当前记忆的副本；`memoryBytes` 是试算后
占用的字节数。预览使用独立脚本池，执行结果只交给请求者。编译错误返回 `422`
和 `diagnostics`，运行错误显示在对应一侧的 `error`。试跑不改变规则版本、记忆或积分。

建议像采运示例一样给 `decide` 标注 SDK 的 `RuleDecisionResult` 返回类型，
让 TypeScript 保留每种动作的字面量类型，及早发现拼错的动作与目标字段。
