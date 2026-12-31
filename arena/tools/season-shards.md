# 双分片负载与恢复验收

在仓库根执行，使用 Node 24 原生 API、当前提交的 `arena/gateway` 和本机编译的
两个相同版本的 Rust authority 子进程。无 npm 安装步骤，不接收外部 URL。
使用独立可执行文件副本，防止第二次启动误用刚被覆盖的 binary。

```sh
export TMPDIR=/usr/local/share/arena-workspace-build
export ARENA_SCRIPT_TOOLCHAIN=/home/user/arena-dec01-design/dec04-playable/runtime-594c3bd/arena/script-toolchain/cli.mjs
copies=$(mktemp -d "$TMPDIR/shard-binaries.XXXXXXXX")
cp "$TMPDIR/cluster-cb084e1" "$TMPDIR/runner-1231" "$copies/"
export ARENA_SCRIPT_RUNNER="$copies/runner-1231"
node --test arena/tests/season-shards.test.mjs
node arena/tools/season-shards.mjs --binary "$copies/cluster-cb084e1" --players 256 --rounds 30 --timeline
```

`--players` 是每端队数，16–256，默认 64。每端固定 256 席、禁用机器人。
测试 `shard-authority-a` 时复制相应 binary，去掉 `--timeline`（#315 本身无此接口）。
`--rounds` 为每个稳定阶段在基线后追加的轮数，5–60，默认 10。
首行打印独占目录中的 `report.json` 路径。结束时只清理本次子进程的两个数据目录，
成功与失败均保留报告，验收失败退出非零。报告不含令牌、原始响应、脚本或子进程日志。

## 负载与断言

- 网关和两端仅监听 `127.0.0.1` 随机端口。子进程用隔离的数据目录、匿名席位、
  `test` 配方（每秒一拍，每 120 秒开新场、600 秒结算）。从合并目录选同期开场的
  1/2 号分片，固定场次，所有席位读写经同一网关。本工具分段测故障，并不等待结算。
- 满座时节点 1 / 2 分别有 48 / 16 队采运脚本和 16 / 48 队争点攻击脚本；
  其余为采集、扩张和防守预制。分别测入场、切预制、发布；两端交叉凭据须为
  401，满座时第 257 队须为 409 `full`。重启后再次检查。
- `healthy` 双端轮询，随后仅 SIGTERM 节点 1，等成功退出。`offline` 检查目录和
  `/readyz` 只剩 1/2，原节点读、入场均 503。节点 2 将一队扩张改为防守，
  整端继续读和推进。`recovery` 在原端口、原卷重启 1，不更新网关路由，同时轮询 2。
  等待 1 不再恢复且两端相差最多 1 拍，逐队核验原令牌、身份、角色、积分与材料、
  预制或发布版本及源文件。`restored` 从全新基线独立验意图，最后读取全员个人战报。

## 读报告

- `httpMs` 按阶段/节点/操作计算成功响应的最近秩 p50/p95/p99、最大值及样本数
  `n`。计时从发起请求到读完整个正文并解析 JSON；每端独立最多 12 个并发，每秒
  发起一轮，上一轮未结束则顺延。`windows.*.sweepMs` 为整端一轮耗时。驱动与网关
  在同一 Node 进程，结果含本机竞争，不是独立测得的服务端耗时。预期拒绝单列
  `expect`；非预期状态、网络错误、超时等另记 `failures`，不重试写入。
- `windows.*.byRule` 是状态采样看到的队数；`timeline.byRule` 是指定窗口逐拍
  核验的队数、队伍拍次和动作次数。每队按首末状态的半开区间 `[首拍, 末拍)`
  向前分页，缺拍、来源或积分衔接错误均不通过。忽略等待与倒地；`selected` 是
  候选动作，`blocked` 是被阻止的动作，`effective` 需对应实际移动、装货、卸货、
  攻击命中、占领/攻城或建修；原地持有不算。每队必须推进，第 i 次追加采样相对
  基线至少推进 i−2 拍（给采样边界与在途拍各留一拍），落后则记入 `stalled`。
  每支 TS 队每个窗口均须有实际动作；无时间线时用己方状态差量作证据。
  追拍与被动控制分不算恢复期动作。
- `scripts.events` 按分片、零起始队列索引、动作拍和类别去重，`stage` 是首次观测
  阶段。启动超时、执行超时、其他报错和恢复分别计数；`lastErrorSamples` 只数仍在
  报错的采样。`timeline.failures` 列实际失败的队伍拍次，勿与事件相加。任一来源
  命中错误均判失败，即使下一拍恢复。时间线不覆盖阶段间空隙，状态事件历史有界。
