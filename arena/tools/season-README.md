# 持续战区 v0.8：本机负载与重启恢复

Linux / Node 22.16+，工具本身无依赖。在仓库根执行。只传入可信、已编译且实现
`arena/season-api.md` 的 Rust authority 可执行文件（不是 URL；357eff1 本身没有战区）。

```sh
node --test arena/tools/season-load.test.mjs
# 已安装仓库原有 tools 依赖时，普通测试入口也会运行 season-*.test.mjs
npm test --prefix arena/tools

AUTHORITY=/absolute/path/to/skyscraper-arena-server
node arena/tools/season-load.mjs --binary "$AUTHORITY" \
  --players 128 --rounds 10 --report /tmp/season-128.json

# 混合模式：使用已安装的本地编译器和 runner，不会下载依赖
RUNTIME=/home/user/arena-dec01-design/dec04-playable/runtime-594c3bd
TMPDIR=/usr/local/share/arena-workspace-build \
ARENA_SCRIPT_RUNNER="$RUNTIME/runner" \
ARENA_SCRIPT_TOOLCHAIN="$RUNTIME/arena/script-toolchain/cli.mjs" \
node arena/tools/season-load.mjs --binary "$AUTHORITY" \
  --players 4 --scripts 1 --rounds 5 --report /tmp/season-ts.json
```

`--report` 必填，每次用新文件，避免覆盖。`--players` 默认 32（2–256），
`--scripts` 默认 0（不超过人数），`--rounds` 默认 5（2–180，重启前后各跑一次）。
600 秒是赛季长度，不是脚本运行时间。TS 队伍并发编译可能占用大量内存，建议从 1 队起。
混合模式的 `TMPDIR` 可替换为其他本机可写目录。`season-haul.mjs` 是独立 TS 示例：
每拍为己方存活角色下达一条指令，空载前往基地附近可见资源点，采集后回家交付。
`scriptEffects.beforeRestart` 从发布响应开始，`scriptEffects.afterRestart` 从原令牌
首次恢复的响应重新开始。分段比较后续 tick 同一名己方存活角色的位置、载货和本队材料。
两段各自的 `moved`、`loaded`、`materialsGained` 是各类变化出现过的队数，可重叠；
`active` 是至少观察到一种变化的脚本队数。每支脚本队在两段都要有变化才通过。
恢复首帧和关机前的差异不计入效果。采运脚本没有材料支出，恢复时材料不得减少，
同一 tick 余额不得变化；若提供 `report.delivered`，还要核对余额增量和交付增量一致。
不一致记为 `requestsMs.restore.failures.materialsRestore`。
按采样判断，可能漏掉两次读取之间完成的动作，不用总分、对手动作或仅 tick 推进代替。

## 流程与判定

1. `mkdtemp` 创建一次性 `ARENA_DATA_DIR`，指定 `ARENA_BIND_ADDR=127.0.0.1`、
   `ARENA_PORT=0`、`ARENA_SEASON_PROFILE=test`、`ARENA_SEASON_CAPACITY=256`。
   只接受子进程 stdout 的 `Arena authority listening on http://127.0.0.1:端口`，
   直连且不跟随重定向。检查最新可加入赛季的 1 秒 tick、600 秒时长、120 秒开季间隔和容量。
2. 同季并发 join，检查席位和令牌唯一；全员按序轮换 gather/expand/defend 下 plan，
   再让前 N 队 POST scripts。每个写入和 state 响应检查本人、赛季、主要字段、
   tick 不回退、预制计划或脚本 hash 和 lastError。每轮并发，整批结束再等 1 秒；
   窗口末每人必须较窗口起点推进，允许单轮相同 tick。
3. HTTP 每次新建连接。偶数下标玩家停止请求两轮，其他人继续，随后全员原令牌
   reconnect，检查离线期间也有推进。SIGTERM 等待正常退出，用相同数据目录
   再启动，不重新加入、不重发计划。全员 restore，随后 postRestart 必须再推进。
4. 启动和退出各限 15 秒，退出超时强杀判失败；请求限 30 秒。失败收齐当前批次后停止。
   正常结束、失败、SIGINT/SIGTERM 均尝试关闭子进程并清理临时数据。

## Wiki 报告

退出码 0 通过、1 实测失败（看 `phase`）、2 参数或文件等错误。JSON 中 `teams`
为配置队数，`recovered` 为原令牌通过恢复校验的队数；`ticks` 为各阶段末的
人数和 tick 范围。`restartMs` 从发出 SIGTERM 到新进程公布端口，不含恢复读取。
`requestsMs` 按操作和 state 阶段分组，含 count、failed、按原因分类的 failures，
以及包含失败样本的最近秩 p50/p95/p99（毫秒，从请求到解析校验完成）。
不输出令牌、响应体、玩家标识或子进程日志。比较时另记机器、authority 提交和运行参数。
单测仅用本机 canned HTTP 响应验证工具行为，不代表 Rust 性能或持久化结果。
