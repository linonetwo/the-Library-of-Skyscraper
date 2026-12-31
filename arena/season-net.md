# 书厅：按预警提前布网

在新建的 `test` 局启用 `ARENA_SEASON_RESOURCE_PVE=1` 或 `ARENA_SEASON_PVE=1`。
第一席先用 [扫描与鉴定](script-sdk/examples/season-pages.ts) 发现西架的配方，再部署
[预警布网](script-sdk/examples/season-net.ts)。旧存档按原能力继续。

侦察员和护卫到材料点，两次采集触发预警。护卫朝东侧施法，示例中 `net:1`
为同层东侧 2.4 米；通用策略按 `world.slowNet.anchors` 返回的可见坐标选点。
`net:0` 为原地，其余点分布于半径 2.4、4 米的两圈，每圈 16 个方位。
消耗 2，蓄力 2 拍，释放后收势 1 拍，起咏后 12 拍方可再用。

从释放拍起生效 6 拍，`untilTick` 当拍失效。网半径 1.5 米，沿楼板和掩体裁剪。
只影响连通地面上的 PvE，叠网仍为 65% 速度；同拍同点的网共用一个区域。
每步先按起点结算移动额度，再以新脚点生成 `hall.nets[].affected` 和
`world.enemies[].speedMilli`，因此当前状态可与上一段位移不同。客户端只显示可见网及可见目标。
