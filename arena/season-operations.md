# 持续战区运行手册

`ARENA_DATA_DIR` 放在可持久存储上，按 `seasons/<profile>` 隔离。保留该目录的整组文件。每组只有一个写入者。`ARENA_SEASON_PROFILE=short` 为 3 小时短赛、每小时开场；`official` 为 72 小时、每 8 小时开场；`test` 为独立开发用的 10 分钟压缩场。`ARENA_SEASON_CAPACITY` 默认 256，指定每场准入上限。这个数字是席位数，实际部署容量取决于同时运行的场次、每支队伍的计算量和存储延迟。

`GET /api/seasons` 中每场提供 `locksAt`（Unix 秒）、`admission` 与 `reason`。短赛在冲突期开始时关闭报名。官方节奏在下一场开启时关闭本场报名。`full`、`locked`、`busy` 只影响新入场。`recovering` 暂停输入，玩家仍能查看上一帧。`settled` 保留结算结果。应优先向已有席位显示继续选项。

在内部网络抓取 `GET /metrics/seasons`，每场按 `season` 标签区分。网关只代理游戏 API 和 WebSocket；抓取由部署网络单独处理。下面为值班观察项：

| 现象 | 指标与处理 |
|---|---|
| 同时开场 | `arena_season_teams`、`arena_season_actors` 为当前数量；`arena_season_admitting` 区分是否还能接收新队 |
| 推进放缓 | `arena_season_behind_ticks` 衡量与赛场时钟的差距，`turn_milliseconds` 已包含 `script_milliseconds`。连续三拍模拟时间达到预算的 90% 即暂缓新队；后台存档另计 |
| 规则报错 | `script_calls_total` 与 `script_errors_total` 为进程内累计值；同时看玩家私有回执，区分超时和规则错误 |
| 进程通信停顿 | 整个执行池的 `arena_season_worker_timeouts_total` 统计首轮通信超过 350 ms 的次数。仅当另有空闲热进程时，同一份观察快照可转交一次，额外最多 150 ms；`arena_season_worker_handoffs_total` 统计转交后收到完整回复的次数（含脚本报错）。玩家脚本自身的预算超时直接结算为错误。 |
| 存储拥塞 | `checkpoint_milliseconds` 是最近一次存档耗时，`checkpoint_errors_total` 每次失败递增。先处理持久卷和延迟；程序重试当前帧，恢复后追拍 |

`season-alerts.yml` 可交给 Prometheus 规则加载器。每个数据目录的进程应使用不同 `instance` 标签。未结算的赛局须保留相同版本的规则执行器、工具链和模拟核心，冷迁移时先停止原进程再复制整个存档并启动新进程。验证 `arena_season_ready` 和现有席位重连后才把流量切回。模拟进程中途退出的恢复测试为 `cargo test --locked --test season_recovery`。

## 在线停招与恢复（单片）

只在权威机操作持久卷，无管理 HTTP 接口。先核对进程使用的 `ARENA_DATA_DIR`、赛制、片号和已有的 `writer.lock`。例如 `official` 第 11 片（片号 0 用 `official`，不加 `-0`）：

```sh
shard_dir="${ARENA_DATA_DIR:?}/seasons/official-11"
test -f "$shard_dir/writer.lock" && touch "$shard_dir/admission.paused"
```

标记存在即停招，内容无关，重启、换窗仍生效；检查出错时保守停招。无需重启、摘路由或改容量。`GET /api/seasons` 的本片各场均带 `admissionPaused:true`，原本开放的场次变为 `admission:"paused"`，其余保留满员、锁定、恢复等原因。本片不报 `nextOpen`；网关从其他片取最早时间，没有则为 `null`。核对本片 `arena_season_admitting` 全为 0，`ready` 仍反映追拍和存档。

匿名新席和 edge 新账号直接 `/join` 返回 409（原有恢复期仍为 503）。已通过准入检查的在途写入可能完成；核对人数稳定。匿名老席沿用原 Bearer，edge 老账号可经原网关重新 `/join`。不影响推进、在局发布、战报与签收；赛程照常开新场，**停招不是停写或停机许可**。

恢复时只移除该片标记 `rm -- "$shard_dir/admission.paused"`，重新核对目录和指标。只有满足原准入条件的场次会回到 `open`。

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

## 同时模拟脚本、玩家查询与再发布

沿用上面的工具链和执行器配置，在 `arena/server` 内运行：

```sh
ARENA_HTTP_SEATS=64 ARENA_HTTP_SECONDS=120 cargo test --release --locked --bin skyscraper-arena-server official_http_traffic -- --ignored --nocapture
```

测试创建临时存档和本机随机端口，在当前真实时钟的九个正式场次中各放入指定数量的新队伍。
各队每 5 秒读取一次状态，每十次读取附加一次轨迹或战报；另每 5 秒在九个世界轮换一次
带新源码的试跑或发布。结束后停服刷盘、逐场回读拍号、席位与队数。输出 HTTP 状态码计数、
有效载荷字节、各请求与模拟耗时的 p95/最大毫秒数、脚本执行数与失败数、时钟落后拍数。
模拟耗时基于 250 ms 左右的指标轮询，每场每拍采一条最新值，追帧期间可能跳过部分拍。
落盘与模拟异步，分别核对写入错误和最终回读。试跑同时核对已发布脚本及草稿的执行结果。
使用本机回环、预先入场和相同的书页脚本，反映持续比赛与脚本编辑的并发成本；
公网网关流量、真实玩家行为、跨机恢复和长局状态膨胀需分别测量。

10 CPU 共享开发机试跑：每场 64 队、124 秒、每 20 毫秒分派一批请求。共 15,736 个 HTTP
请求，225 个场次拍，14,400 次在线决策；请求、试跑、在线决策和刷盘零错误，九场回读成功。
查询的 p95 为 4 ms，试跑 893 ms（13 次）、发布 876 ms（12 次），模拟 1,095 ms，最大落后 1 拍。
新增容量优先在独立主机开新分片；同机复制进程仍共用 CPU 和磁盘。

当前为单写者本地持久卷部署。`official` 选择赛程参数。跨机器路由、正式账号验证、异地备份及高可用切换需分别验收。

## 官方服冷备与换机

以下从仓库根目录执行，使用 Linux、Node 22+ 和服务账号独占的本地目录。工具不联网、不代停服务、不读取认证环境配置。只操作**完整 `ARENA_DATA_DIR`**，不要指向某一场或某一分片。检查点、日志、隐藏文件、分片下的 `seat-key.sha256`、封榜 `.results` 和整个 `.receipts/` 必须一起保留。丢失签收记录可能让已签收的奖励重新显示待领。

1. 记录 UTC 时间、版本、profile、shard、容量、各活跃场 tick、预期的封榜与签收数量。网关停流，禁止守护程序自动拉起；向所有使用该卷的进程发 SIGTERM，等正常退出，检查最终刷盘日志。异常退出或保存失败先排障，不宣告零丢失。`--stopped` 是值班员确认，不是锁；前后两次扫描不能代替停机。
2. 在另一私有卷选新路径。目标父目录必须已存在、可写且可信，目标本身不存在或为空目录，不可用挂载点本身。预留至少一份完整数据和余量。源和目标互不包含，无软链接、硬链接、特殊文件或嵌套挂载。只支持普通 UTF-8 文件名。不要把密钥文件放进数据卷。

```sh
node arena/tools/season-cold.mjs backup /srv/arena/data /vault/rotation-01 --stopped
```

3. JSON 行依次报告 `scan → copy → verify → complete`，含耗时（毫秒）、文件数与字节数，每百文件报告复制进展。只接受退出码 0 且有 `complete`；对照检查点、封榜、签收文件数（计数不是业务校验）。将 **digest** 与版本、时间另存于受控值班记录。摘要覆盖相对路径、文件内容和空目录，不含时间戳、属主与权限；它不提供加密或防伪。备份含玩家私有数据，使用加密存储和受控离线转运；保留多代、至少一份离机副本，定期抽样恢复，按可容忍丢失窗口安排周期。禁止提交到仓库。
4. 在 B 上离线挂载副本，用 A 的记录设置 `COLD_DIGEST`，不能从待验副本重算后代入。工具先查摘要，再写同级私有暂存目录，刷盘、复核两端后原子改名。失败不启动；检查空间和源卷，隔离 `.cold-partial-*`，核实后再处理。不要将残留目录作为数据源。输出文件权限 0600、目录仅服务账号访问。

```sh
node arena/tools/season-cold.mjs restore /vault/rotation-01 /srv/arena/restored-01 "$COLD_DIGEST"
```

5. 初次启动前通过独立密钥管理恢复原 `ARENA_SEASON_SEAT_KEY`、账户映射和与网关匹配的 `ARENA_SEASON_EDGE_KEY`；指纹不能还原密钥。按原版本和分片参数将 B 指向新目录，A 保持停机。先隔离启动，逐场检查 `ready=1`、追拍进度、无新增落盘或规则错误。用授权验收账号验证原席位、源码版本和后续实际执行，核对 `/report` 的排名分数和 `GET /settlement` 的 claimed、原凭据及证据标识。生产验收不发起新签收。不记录 Cookie、票据、账户、源码或回执正文。
6. 全部通过才切流，记录停流至恢复服务的实际时长和恢复点。失败时停 B，保留两端与备份；未接收新写入且确认可回退才重新启 A。若 B 已接收写入或发生签收，先核账、从最新一致数据重新冷迁移，不能直接回切旧盘或合并目录。

### 隔离演练

```sh
TMPDIR=/mnt/build/private ARENA_COLD_AUTHORITY=/opt/arena/authority \
  ARENA_SCRIPT_RUNNER=/opt/arena/runner \
  ARENA_SCRIPT_TOOLCHAIN=/opt/arena/script-toolchain/cli.mjs \
  node --test arena/tests/season-cold*.test.mjs
```

使用存在的私有临时目录和绝对路径。未设 `ARENA_COLD_AUTHORITY` 仅运行文件测试。演练不接生产卷：随机账户和密钥，仅监听回环随机端口。按签收集成测试方法，在临时 `test` 场停机副本构造过期的 15 分检查点；真实 A 进程负责封榜、签收和另一场 TS 发布。停 A 后备份、恢复，B 以新网关签名密钥和原席位密钥启动，验证旧票据、重登、源码与继续执行、榜单、重复签收全回执一致。最后复核 A 和备份摘要，清理演练临时目录。

`stop-a` 与 `verified-b` 报告拍数；`restoreToReadyMs` 从开始恢复到业务检查通过，`downtimeMs` 从请求 A 停机算起，包含备份。还须看到 `preserved` 和测试通过。该演练不计跨机传输、真实网关切流、部署和大卷追拍成本，不是官方服 RTO 承诺。
