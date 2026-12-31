# 持续战区分片入口

一场由一个 Rust 权威进程独占，网关只负责发现和转发。每台节点同时运行自己的
模拟、TS 执行器和开服时钟。共用同一开服配方，保持各机器时钟同步。示例用 Node 24，
无需额外 npm 包。在三个终端中分别运行：

```sh
ARENA_BIND_ADDR=127.0.0.1 ARENA_PORT=8811 ARENA_DATA_DIR=./node-1 ARENA_SEASON_SHARD=1 ./skyscraper-arena-server
ARENA_BIND_ADDR=127.0.0.1 ARENA_PORT=8812 ARENA_DATA_DIR=./node-2 ARENA_SEASON_SHARD=2 ./skyscraper-arena-server
ARENA_SEASON_NODES='{"1":"http://127.0.0.1:8811","2":"http://127.0.0.1:8812"}' node server.mjs
```

部署入口把同源 `/api/seasons` 及下级路径转给 `127.0.0.1:8798`；监听地址和端口分别用
`ARENA_GATEWAY_BIND` 和 `ARENA_GATEWAY_PORT` 设置。权威进程、`/metrics/seasons` 和
存档卷留在内网。这里是匿名试玩网关，正式身份由部署方认证层接入。

* `ARENA_SEASON_SHARD=0` 或省略时保留原 `short-<秒>` 和目录，映射到 `"0"`。
  其他正整数得到 `short-<分片>-<秒>`，归档也按原编号路由。编号跟随存档卷，
  移机时保留编号和私有数据，确认旧实例退出后再启动新实例。
* 目录并发读取各节点，按开场时间、开放状态和已占比例排序。
  `/healthz` 看进程，`/readyz` 看可用节点数，全部离线时目录与就绪探针返回 503。
  离线节点上的老席位仍属于原场次；其他节点继续运行。
* 新增分片增加并行场次数。单场容量、重启恢复与地图内部分区是独立问题。

`ARENA_TEST_AUTHORITY=/绝对路径/skyscraper-arena-server node --test cluster.test.mjs`
启动两个临时进程，测试席位隔离、单侧中断、另一场换策和原场重新接入。
