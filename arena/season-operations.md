# 持续战区运行手册

`ARENA_DATA_DIR` 放在可持久存储上，按 `seasons/<profile>` 隔离。保留该目录的整组文件。每组只有一个写入者。`ARENA_SEASON_PROFILE=short` 为 3 小时短赛、每小时开场；`official` 为 72 小时、每 8 小时开场；`test` 为独立开发用的 10 分钟压缩场。`ARENA_SEASON_CAPACITY` 默认 256，指定每场准入上限。这个数字是席位数，实际部署容量取决于同时运行的场次、每支队伍的计算量和存储延迟。

`GET /api/seasons` 中每场提供 `locksAt`（Unix 秒）、`admission` 与 `reason`。短赛在冲突期开始时关闭报名。官方节奏在下一场开启时关闭本场报名。`full`、`locked`、`busy` 只影响新入场。`recovering` 暂停输入，玩家仍能查看上一帧。`settled` 保留结算结果。应优先向已有席位显示继续选项。

在内部网络抓取 `GET /metrics/seasons`，每场按 `season` 标签区分。网关只代理游戏 API 和 WebSocket；抓取由部署网络单独处理。下面为值班观察项：

| 现象 | 指标与处理 |
|---|---|
| 同时开场 | `arena_season_teams`、`arena_season_actors` 为当前数量；`arena_season_admitting` 区分是否还能接收新队 |
| 推进放缓 | `arena_season_behind_ticks` 衡量与赛场时钟的差距，`turn_milliseconds` 已包含 `script_milliseconds`。连续三拍模拟时间达到预算的 90% 即暂缓新队；后台存档另计 |
| 规则报错 | `script_calls_total` 与 `script_errors_total` 为进程内累计值；同时看玩家私有回执，区分超时和规则错误 |
| 存储拥塞 | `checkpoint_milliseconds` 是最近一次存档耗时，`checkpoint_errors_total` 每次失败递增。先处理持久卷和延迟；程序重试当前帧，恢复后追拍 |

`season-alerts.yml` 可交给 Prometheus 规则加载器。每个数据目录的进程应使用不同 `instance` 标签。未结算的赛局须保留相同版本的规则执行器、工具链和模拟核心，冷迁移时先停止原进程再复制整个存档并启动新进程。验证 `arena_season_ready` 和现有席位重连后才把流量切回。模拟进程中途退出的恢复测试为 `cargo test --locked --test season_recovery`。

## 九个重叠场次的容量试跑

在实际候选主机先跑九场，而非只开满一场。将 `TMPDIR` 指向与存档盘性能相当的临时目录；
`ARENA_SCRIPT_RUNNER`、`ARENA_SCRIPT_TOOLCHAIN` 分别指向当前执行器及工具链入口。
在 `arena/server` 执行：

```sh
ARENA_WAVE_SEATS=128 ARENA_WAVE_TURNS=68 cargo test --release --locked --bin skyscraper-arena-server official_cadence -- --ignored --nocapture
```

以第九场开场为起点，另外八场用相应阶段的时钟和新建队伍，全部运行 `season-pages.ts`。
每拍九场同时进入实际 `tick`，共用 V8 池；等待九份存档写完再发下一拍，最后重读存档。
`scripts_ms` 含共享执行池排队；`sim_ms` 和 `durable_ms` 分别是各场从启动到完成模拟、完成刷盘的最大耗时；
`wall_ms` 是九场整轮经过时间，`failed` 统计该拍失败的脚本数。人工推进时间，无客户端请求。

按每拍 5 秒并为玩家请求、复杂脚本、地图增长和故障追拍保留余量。例如开发机 10 CPU、8 个执行器，
每场 128 队的前十轮最慢 2.754 秒，192 队 4.661 秒，256 队 9.102 秒且一次失败。
延长至 68 轮时，128 队档 p95 为 5.170 秒、5 轮超时，96 队档 72 轮 p95 为 3.487 秒、
最慢 3.686 秒、62,208 次脚本执行零失败。此机应从每场 96 队或更低开始混合访问复测；
补足整局读写和代表性玩家脚本后再定正式上限。脚本执行零失败和每拍都按时是两个独立指标。
新增容量优先在独立主机开新分片；同机复制进程仍共用 CPU 和磁盘。

当前为单写者本地持久卷部署。`official` 选择赛程参数。跨机器路由、正式账号验证、异地备份及高可用切换需分别验收。
