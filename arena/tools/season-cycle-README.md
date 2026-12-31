# 持续战区整季验收

在 [短程负载工具](season-README.md) 基础上对 `test` 或 `short` 档完整跑一季。使用 Node 22.16+
原生 API、已编译的本机 authority 和已有的 runner / toolchain。不安装依赖，
不连接已运行的实例；只读写本次子进程的回环端口。服务端需提供个人状态、结算 `result` 和 `/report` 战报。

```sh
export TMPDIR=/usr/local/share/arena-workspace-build
export ARENA_SCRIPT_TOOLCHAIN="$PWD/arena/script-toolchain/cli.mjs"
export ARENA_SCRIPT_RUNNER="$TMPDIR/runner-1231"
CYCLE_DIR=$(mktemp -d "$TMPDIR/season-cycle.XXXXXXXX")
cp --reflink=never "$TMPDIR/authority-752c6bef" "$CYCLE_DIR/authority"
node arena/tools/season-cycle.mjs --profile test --binary "$CYCLE_DIR/authority" \
  --players 72 --report "$CYCLE_DIR/cycle72.json"
node --test arena/tools/season-cycle.test.mjs arena/tools/season-load.test.mjs
```

若不提供两个 `ARENA_SCRIPT_*` 变量，单测跳过真实 runner 决策对照；整季验收需要
可用的工具链和运行器。使用稳定副本以保证重启前后是同一版本。
脚本等待下一个对齐 Unix 时间的开场边界，启动时要求 tick 0。日志先打印预计开场 UTC。
`--profile` 默认 `test`，不接受 `official`。子进程固定 256 席，不自动补队，不继承部署的分片或签名密钥。

| `--profile` | 每拍 | 开场间隔（最长额外等待） | 正赛时长 | 各阶段结束拍 | 重启拍 |
|---|---|---|---|---|---|
| `test` | 1 秒 | 2 分钟 | 10 分钟 | 200 / 400 / 600 | 300 |
| `short` | 2 秒 | 1 小时 | 3 小时 | 1800 / 3600 / 5400 | 2700 |

三小时调度使用同一条命令，改为 `--profile short --report "$CYCLE_DIR/short72.json"`。
建议在整点前启动，给进程预留开场等待、完整三小时、最多 60 秒追拍及终局校验的时间。

`--players` 64–128，默认 72；`--report` 为新文件，不覆盖。进程结束时清理
`mkdtemp` 创建的 authority 数据目录。可执行副本和报告保留在示例的 `CYCLE_DIR`。
退出码 0 通过、1 验收失败、2 参数或本机文件错误。

## 负载与对照

按玩家编号排序，每六队为一组，逐组轮换策略起点以分散出生位置。默认每种策略各 12 队：

| 标识 | 行为 |
|---|---|
| gather / expand / defend | 预制采集、扩张、驻防，自动选点 |
| haul | TS 全队采运，复用短测项目 |
| assault | TS 三人向核心推进，优先攻击同室敌人，在核心尝试占领 |
| frontier | TS 优先就近抢占书架和资源点，遇敌优先攻击，控制后继续扩张 |

脚本编译前统一用 defend，`configuredTick` 表示全员配置完成时的最大拍数。
按赛制每拍并发读取一次个人状态，不重叠发起两批。首个开场间隔的后段约四分之一玩家
断开请求，保留原令牌。下一赛季开场后新建一个独立探针席位，核对
该席位身份及跨季令牌 401；不计入主场人数。半程 SIGTERM，原目录按同一赛制重新启动，
全员恢复后逐人确认继续推进。以上操作按实际观测 tick 触发。

## 如何读报告

- `profile` 和 `clock` 记录赛制、开场间隔、总拍数和各探针计划拍数。
  `phases` 是观测到各阶段的队数；每次采样按实际总拍数的三等分检查，
  不要求每队每拍恰好采到一次。`repeatRounds` 统计相邻轮次最高 tick 不变的次数。
- 除当前 `script.lastError` 外，逐次检查个人 `events` 中本次发布后的 `script` 事件。
  `scriptEvents` 按本地席位序号、动作拍 `tick` 和类别去重，记录策略、首次读到的拍
  `observed` 和请求阶段 `source`，不保存原文。`issues` 分开计数 `startupTimeout`、
  `workerTimeout`、`otherTimeout`、`scriptError`。例如第 303 拍才看到第 300 拍超时和
  301 拍恢复，即使 `lastError` 已清空，仍记录一次失败，跑完后退出 1。`recovered` 本身
  不算失败，也不抵消错误。历史事件不计入 HTTP 失败；同一错误可能同时命中采样和事件
  检查，不能相加。只统计服务端仍保留的事件，长时间断线可能错过已滚出窗口的记录。
- 每次核对排行榜包含全员、无重复、降序、并列跳号（1、1、3）；个人得分必须等于
  `delivered + controlScore + 5 × defeats + objective`。`objective` 只加同一份 `/state`
  中本队已完成目标的 `scoreValue`，不写死分值，不合计未完成项目，也不依赖事件尾窗。
  检查完成拍、进度和奖励凭据不重复；旧局没有目标按 0 分。`strategies` 和 `results`
  分开列出 `objective`，总分已经含奖励。只允许最后一拍出现 `result`；
  所有席位的最终排名表必须一致，且个人结果与排名表及个人 `report` 一致。
- `verifiedReports` 是核对通过的终局 `/report` 数。`results[].receipts` 记录目标、阶段、
  完成拍、奖励分和事件 ID，不记录席位凭据。已领回执不能消失或在重启后改写。
  终局核对 `breakdown`、阶段切点、目标列表和 `scoreLedger`，允许 `droppedEvents`
  覆盖的早期奖励滚出尾窗；仍在窗口内的回执必须能定位到本队同一笔奖励事件。
- `strategies` 给出总量和每队均值。`spent` 为 `12 + delivered - materials`，
  由初始库存、交付和结余反推，不细分建造和维修。`captures` 含反复夺取；
  `attacked`、`moved` 统计观察到对应动作的队数，不是命中数。`results` 是匿名终局明细。
  单场受到地图、位置、交战对象、编译窗口等影响，不能据此推断长期策略强弱。
- 结算后以有效请求分别再尝试加入、改计划、发布，要求三次 409，稍后全员复读，
  完整个体 State 必须保持一致。`requestsMs` 分组统计 p50/p95/p99 和失败分类；
  明确预期的 401/409 记为成功。任何观测到的脚本错误或请求校验失败均使 `ok` 为假。
  常规轮询失败会在计数中保留并继续取样；启动或必要配置失败时查看 `stage` 和 `issues`。
