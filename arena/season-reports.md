# 战区分项与归档

`GET /api/seasons/{id}/report` 用本场席位的 Bearer 凭据读取个人报告。
赛中、结算后和移出活跃列表后的请求相同。活跃场次仍可用 `/state` 看当前战况。

- `season` 与 `standings` 沿用战区公开摘要和排名，同分并列；
  `playerId`、`rank`、`score` 对应本队。
- `breakdown.deliveries`、`control`、`combat` 均是分值，三项合计为 `score`。
  `report` 是交付量、占点次数、击倒数和控制得分等统计，避免与分值重复相加。
- `materials` 为当前材料，`rule` 为预制类型，或脚本的 `sourceHash` 和 `publishedAtTick`。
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
当前范围为战绩，账户奖励、逐笔积分事件和整季录像另交付。
