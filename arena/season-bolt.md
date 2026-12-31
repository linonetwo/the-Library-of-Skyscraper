# 书厅投射术 `folio-bolt`（测试战区）

新建 `test` 局时同时启用 `ARENA_SEASON_RESOURCE_PVE=1` 和 `ARENA_SEASON_FOLIO_BOLT=1`。
原局从存档续行。学会书页的守卫从 `ctx.world.folioBolt` 读取 `known`、`actorId`、
`readyTick` 和可选择的 `targets`。用目标 `id` 提交 `cast`，咏唱绑定该条意图和观测拍。
准星坐标是脚点上方 1.6 米。当前只对同室可见、距射手 8 米以内的 PvE 守卫生效。

| 权威拍 | 行为 |
| --- | --- |
| T | 起手，消耗 2，下一次最早 T+12。战区需容纳到 T+4。 |
| T+2 | 再看原点、目标和视野，确定三维方向。释放时伤害为零。 |
| T+3、T+4 | 每拍沿原方向走最多 4 米，按第一接触截断。打中实扣至多 12，同拍多次接触共用剩余 HP。 |

队友可以报点，但桥板照样挡箭。出手后换脚点能闪开；射手离开后箭继续飞行。
书厅 `casts` 供画面同步，`timeline.frames[].boltEvents` 供本人复盘，含起手前的
`observedTick`、`intentIndex`、`skillSourceHash` 及每段的 `segment`。按 `castId`、
`seq` 合并，失去视野时隐藏接触回执。重启从已记录的方向与拍数继续飞行。
