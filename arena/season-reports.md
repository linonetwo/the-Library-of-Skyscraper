# 战区分项与归档

`GET /api/seasons/{id}/report` 用本场席位的 Bearer 凭据读取个人报告。
赛中、结算后和移出活跃列表后的请求相同。活跃场次仍可用 `/state` 看当前战况。

- `season` 与 `standings` 沿用战区公开摘要和排名，同分并列；
  `playerId`、`rank`、`score` 对应本队。
- `breakdown.deliveries`、`control`、`combat`、`objective` 均是分值，合计为 `score`。
  `report` 是交付量、占点次数、击倒数和控制得分等统计，避免与分值重复相加。
- `materials` 为当前材料，`rule` 为预制类型，或脚本的 `sourceHash` 和 `publishedAtTick`。
- `scriptHealth` 只统计本队实际结算的 TS 决策，预演和预制规则除外。旧归档可缺此项。
  `firstTick` 为开始记录的首个结果拍（尚无记录时为 `null`），`decisions` 和 `failures` 是累计执行和失败次数。
  `incidents` 按时间保留最近六组，同次部署连续相同错误合为一组。每组含 `sourceHash`、
  `publishedAtTick`、`firstTick`、`lastTick`、`failures`、`message`，拍号与回放一致。
  `recoveredAtTick` 为紧随其后的同次部署成功拍；错误变化、换版或改用预制时保留 `null`。
- `closedPhases` 在每个阶段结束时记一次 `phase`、`throughTick`、`score`、`report`、
  `materials` 和 `rule`。数值为截至该拍的累计值，两次相减得到阶段变化。
  中途加入、升级前已结束的阶段无快照。

最后一拍持久化后在同一目录写入独立的 `<id>.results`。归档里有共用排名及
按席位摘要索引的个人卡片，所以与权威存档一起放在私有卷；HTTP 只交付本队的卡片。
后续启动直接跳过已归档、已超出活跃窗口的世界。保留完整存档供故障恢复。
归档读取发现 JSON 损坏、场次不符或卡片结构异常时，服务端按需从同场最终检查点
重建，不重放写入日志。损坏文件在私有卷保留为 `<id>.results.corrupt-<唯一编号>`，
新归档落盘后原子替换。若检查点缺失、场次不符、尚未结算或无法安全替换，返回 503，
不使用其他场次的数据。机器人参与公共排名，但没有个人卡片。
账户奖励和整季录像不在本接口范围内。

## 本队计分证据

`/report` 增加 `scoreLedger`，不改 `/state`、榜单或认证。示例：在决策拍 199
首次运回 4 份材料，交付 4 分、开局目标 5 分。完成本拍时世界时钟为 200，开局期刚结束。

```json
{
  "trackedFromTick": 199,
  "priorScore": 0,
  "bySource": {"resource_efficiency":4,"combat":0,"control":0,"catalog":0,"objective":5},
  "byPhase": {
    "opening":   {"resource_efficiency":4,"combat":0,"control":0,"catalog":0,"objective":5},
    "expansion": {"resource_efficiency":0,"combat":0,"control":0,"catalog":0,"objective":0},
    "conflict":  {"resource_efficiency":0,"combat":0,"control":0,"catalog":0,"objective":0}
  },
  "events": [{
    "eventId":"test-7-0:p1:1","tick":199,"phase":"opening","playerId":"p1",
    "source":"resource_efficiency","amount":4,"reason":"delivery","entityId":"p1-gatherer"
  },{
    "eventId":"test-7-0:p1:2","tick":199,"phase":"opening","playerId":"p1",
    "source":"objective","amount":5,"reason":"objectiveCompleted","objectiveId":"delivery"
  }],
  "droppedEvents": 0
}
```

|来源 `source`|原因 `reason`|实际结算依据|
|---|---|---|
|`resource_efficiency`|`delivery`|交付到家，每份 1 分；实体是运送者|
|`combat`|`defeat`|按原伤害归属击倒一次 5 分；实体是被击倒者|
|`control`|`controlIncome`|每 10 拍资源点收入；旧规则下还包括走廊|
|`catalog`|`catalogIncome`|同批书架、核心书库的实际控制收入|
|`objective`|`objectiveCompleted`|完成本阶段目标时唯一的一笔奖励|

每队每次周期结算每个来源至多一笔；仅唯一房间贡献时带 `entityId`。控制与编目是
原 `breakdown.control` 的拆分，不能重复相加。沿用本局冻结的控制规则；驻防规则下，
空置无塔或受到争夺的点不产分。书架和核心按实际结算的基础分及编目科技加成
一起计入 `catalog`，不另发一笔科技分。

- `byPhase` 是各阶段的独立分项，不是累计值。按来源相加得 `bySource`；
  `priorScore + sum(bySource) == score`。`closedPhases` 仍为累计快照。
- `events` 最近 16 条正序，不是全部历史；`droppedEvents` 只统计开始记录后已淘汰的条数。
  `eventId` 由含分片的场次 ID、本队 ID 和递增序号组成，跨重启稳定。同一 `tick` 可有多笔。
  对齐回放时用决策拍 `n`，包括 `n+1` 时钟处到账的周期分。若同拍较早的事件已被淘汰，
  不要用尾窗重算该帧的完整 `scoreDelta`。
- 中途加入从入场拍开始；旧档从恢复拍 `trackedFromTick` 起记录，旧总分归 `priorScore`，
  不伪造其分项或事件。旧 `.results` 无 `scoreLedger` 时按原战报显示。

## 阶段目标

`/state` 和 `/report` 的 `objectives` 为本队三个阶段的目标，TS 只读
`ctx.player.objective`（当期目标或 `null`）。无须接取或领奖，不接受脚本自报进度。
新局在创建时冻结 [目标配置](server/src/seasons/objectives.json)，修改配置只影响以后新开场次。
旧局含后入场席位均保持原评分，返回 `[]`。旧归档缺字段视作无目标、无目标分。

```json
{"objectiveId":"delivery","phase":"opening","state":"completed","metric":"deliveries",
 "progress":1,"progressRequired":1,"scoreValue":5,"startsAtTick":0,"expiresAtTick":200,
 "completedAtTick":199,"rewardEventId":"test-7-0:p1:2"}
```

默认开局一次实际交付 `delivery`（5 分），扩张累计 10 分书架收入 `shelf`（10 分），
冲突累计 50 分核心收入 `core`（15 分）。编目事件的 `catalogSplit:{shelf,core}`
是已结算分值的拆分，不额外加分，对应目标指标 `shelfScore`、`coreScore`。
`Team::settle_score` 在入账时消费权威事件，达标仅经 `score::objective` 发奖一次；
奖励事件不再推进目标。进度封顶，奖励事件滚出尾窗后完成凭据仍可读。

使用服务端 `season.tick` 及 `[startsAtTick,expiresAtTick)`，按决策拍判定：
未开始 `available`，进行中 `active`，未达标保留进度并 `expired`，已发奖 `completed`。
未完成时 `completedAtTick` 和 `rewardEventId` 均为 `null`。
