# 持续战区 · 本队最近决策

用[战区入场](season-api.md)取得的 Bearer 票据读取。只读，不推进模拟。
没有指定玩家的参数；票据无效返回 401，战区已归档返回 404，未知参数返回 400。
不要把票据放进 URL 或 MCP 工具输出。

```http
GET /api/seasons/test-0/timeline?limit=1
Authorization: Bearer <入场票据>
```

示例（真实 TS 采集拍，战区 ID 和哈希已简化；`actors` 仅展开第一人，实际固定三人）：

```json
{
  "seasonId": "test-0", "playerId": "p1", "tick": 43, "joinedAtTick": 41,
  "gaps": [], "nextBeforeTick": 42,
  "frames": [{
    "tick": 42, "phase": "opening", "settled": false,
    "source": {"kind":"script","sourceHash":"9d13b7…","publishedAtTick":42},
    "failure": null, "scoreBefore": 0, "scoreAfter": 0, "scoreDelta": 0,
    "actors": [{
      "actorId": "p1-scout", "intent": {"type":"gather"}, "priority": 60,
      "before": {"hp":100,"roomId":"pcg:3:0","cargo":0,"state":"moving","reviveAt":null},
      "hpAfterCombat": 100,
      "after": {"hp":100,"roomId":"pcg:3:0","cargo":5,"state":"gathering","reviveAt":null},
      "blockedReason": null
    }]
  }]
}
```

## 分页与断点

- 省略 `beforeTick` 从最新拍读，`limit` 默认 12，夹在 1–24 之间。页内从旧到新。
  上例下一页请求 `?limit=1&beforeTick=42`，不含 42。`nextBeforeTick:null` 表示无更早的可读帧。
  客户端按 `(seasonId,playerId,帧 tick)` 去重。无已完成拍时 `frames:[]`。
- 顶层 `tick` 是当前世界时钟；帧 `tick=n` 是脚本看到的时钟，`phase` 是当时阶段。
  `after` 已完成第 `n+1` 拍的恢复和计分，`settled:true` 是结算前最后一次决策。
- 每队只留最近 64 拍。运行中随权威存档保存最新一拍；最近五拍含[书箭回执](season-bolt.md)的队伍保留五拍。结算存档保存整个剩余末段。
  不另写全图、不保存每拍世界副本，不向 `/state`、脚本或其他队附送轨迹。
  这是近期复盘证据，不是整场可重放的输入日志。
- `gaps` 针对可用历史整体，与分页无关。`{"fromTick":41,"toTick":44}` 表示缺少
  41、42、43（淘汰、重启等），应断开曲线。旧档 `joinedAtTick:null`、缺口起点为 `null`
  表示不知道更早历史，不能推断入场时刻或补造等待动作。

## 每拍读法

- 版本沿用 `/state.script` 的 `sourceHash` 和 `publishedAtTick`，按当拍保存，不查当前发布版本。
  预制为 `{"kind":"preset","plan":{"preset":"expand","target":null,"study":"logistics"}}`，
  `study` 可省略。`failure` 是当拍脚本失败信息，显示时作纯文本处理；失败时不改用预制。
- `intent` 只记录优先级胜出的动作，等优先级取最后一条；预制和研读 `priority:null`。
  `wait` 是无动作，已倒地不能接单为 `intent:null`。`move/claim/build` 带 `roomId`，
  `repair` 带 `buildingId`，`attack` 带当时可见的 `targetId`，`gather/deliver` 无参数。
  `loadForStudy/study` 带目的书架 `roomId` 和 `tech`。选中不等于成功，要读 `blockedReason`。
- 同拍攻击先同时结算；双方都倒地也可能都打中。`hpAfterCombat` 在移动、研读、恢复之前。
  `downedInCombat` 表示非攻击行动被本拍击倒打断，`downed` 是拍前已倒地（拍末可能复活）。
  `scoreDelta` 为本队全拍积分净变化，含击倒、交付与周期控制分，不是某个人单独的得分。
- 其他阻塞：`invalidTarget/outOfRange/baseProtected`（攻击），`notAtTarget`（本地动作选错房），
  `noResources/cargoFull/emptyCargo/notAtHome`（采运），`claimLocked/contested`（控制），
  `notControlled/towerExists/noDamagedTower/materials`（建修）；研读沿用
  [原回执](season-economy.md)的 `blockedReason`。`null` 表示未报告阻塞，不代表一定有收益。
