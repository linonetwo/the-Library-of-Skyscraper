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
存档卷留在内网。以上默认是匿名试玩，不需要认证配置。

* `ARENA_SEASON_SHARD=0` 或省略时保留原 `short-<秒>` 和目录，映射到 `"0"`。
  其他正整数得到 `short-<分片>-<秒>`，归档也按原编号路由。编号跟随存档卷，
  移机时保留编号和私有数据，确认旧实例退出后再启动新实例。
* 目录并发读取各节点，按开场时间、开放状态和已占比例排序。
  `/healthz` 看进程，`/readyz` 看可用节点数，全部离线时目录与就绪探针返回 503。
  离线节点上的老席位仍属于原场次；其他节点继续运行。
* 新增分片增加并行场次数。单场容量、重启恢复与地图内部分区是独立问题。

`ARENA_TEST_AUTHORITY=/绝对路径/skyscraper-arena-server node --test cluster.test.mjs`
启动两个临时进程，测试席位隔离、单侧中断、写入去向和原端口原卷恢复。
期间只轮询指标来测失联与恢复耗时，约需 20 秒。无需二进制的测试：
`node --test ../tests/gateway-metrics.test.mjs`。

## 分片观测（可选）

在启动网关的命令前加 `ARENA_GATEWAY_METRICS_PORT=8799`。默认关闭；开启后仅在
`127.0.0.1:8799/metrics` 响应 GET。使用本机采集器，不通过游戏入口代理。
按每个网关实例配置 `job_name: arena-gateway`、唯一 `instance`、10 秒抓取周期，
加载 `../season-alerts.yml`。取消端口配置并重启即可关闭，记得同步移除抓取目标。
可在本目录离线执行 `promtool check rules ../season-alerts.yml` 和
`promtool test rules ../tests/gateway-alerts.test.yml`，核对告警时窗、实例隔离和恢复。

* `arena_gateway_shard_available{shard="1"} 0` 表示该网关无法发现 1 号分片。
  `/readyz` 只要还有节点就返回 200。连续 30 秒单片不可用告警，全灭 10 秒升级。
  查该实例 stderr 的 `shard` 事件：`connection`、`timeout`、`http`、`format`、
  `mode`、`shard` 或 `recovered`。`ms` 是单次目录请求耗时，不是停机时长。
* `arena_gateway_directory_timestamp_seconds` 是最近一轮完成时间（Unix 秒）。
  指标抓取可复用 10 秒内的结果，否则主动并发读取各节点；与公开目录合并在途请求。
  公开目录和就绪检查不使用缓存。抓取失败或样本过期看观测中断告警，不能视为恢复。
* 目录可见不代表原场已追拍。保持原编号、原卷单写，不重试到其他节点。
  按 `../season-operations.md` 核对 `arena_season_ready` 和原席重连。

## 正式席位（可选，需支持 #312 的节点）

正式入口与匿名入口分别运行，各自配置 `ARENA_SEASON_NODES`，不混用节点和存档。
正式节点设置 `ARENA_SEASON_EDGE_KEY` 和仅节点持有的稳定 `ARENA_SEASON_SEAT_KEY`。
正式网关只设置以下两项身份配置：

* `ARENA_SEASON_EDGE_KEY`：与这些节点共享的 32 字节随机签名密钥，Base64URL 无填充。
* `ARENA_GATEWAY_AUTH_URL`：运营者提供的同源会话查询地址，如 `https://arena.example/session`。
  浏览器在该源 POST `/api/seasons/{id}/join`；网关核对 Origin，仅带 Cookie 向固定地址
  GET，不跟随重定向。认证成功返回 `200 {"subject":"issuer:stable-id"}`，未认证返回 401。
  也可直接调用 `gateway(nodes, { edgeKey, resolveSubject })`，解析器从可信会话取得
  稳定标识或返回 `null`，不可直接使用来客自报的账号头。

目录只计入模式匹配的节点，正式目录顶层为 `joinMode:"edge"`。即使已满，换设备也可
通过原 `/join` 恢复席位；后续仍用 Bearer。只在内网向节点发送签名三头，不记录凭据。
用含 #312 与 #315 的 `ARENA_TEST_AUTHORITY` 运行 `node --test cluster.test.mjs identity.test.mjs`，
身份测试只访问本机模拟会话端点。

## 终局凭据（可选，需支持 #342 的正式节点）

沿用上面的认证配置，不增加密钥。网关每次重新解析会话、校验原分片及 `joinMode`，
按 `arena-season-settlement-v1`、实际方法和完整路径签名。`/join`、查、领三种签名不可互换。
节点仅收到网关生成的身份头，不收到 Cookie、Bearer 或外部传入的身份头。归档后仍按
原 `seasonId` 路由，不要求目录列出这场，也不用重新加入。匿名局仍使用原战报。

**前端**：正式入口 `joinMode === "edge"` 下保存完整场次 ID。登录后同源调用，不传查询串、
正文、玩家 ID 或票据。首次只查，用户明确点击领取后重查；确认仍是画面中的待领凭据，
再将原 `receiptId` 和 `evidenceId` 用点拼接，保留两端的标准双引号：

```js
async function settlement(seasonId, shown) {
  const headers = {};
  if (shown) {
    const fresh = await settlement(seasonId);
    if (shown.state !== "pending" || fresh.state !== "pending" ||
        ["seasonId", "playerId", "receiptId", "evidenceId"].some(k => !shown[k] || shown[k] !== fresh[k]))
      throw Error("凭据已变化，请重新查询");
    headers["If-Match"] = `"${shown.receiptId}.${shown.evidenceId}"`;
  }
  const r = await fetch(`/api/seasons/${encodeURIComponent(seasonId)}/settlement`, {
    method: shown ? "POST" : "GET", headers, credentials: "same-origin", redirect: "error", cache: "no-store",
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
```

网关只在已认证的结算 POST 转发 `If-Match`。由权威端按当前账号核对条件；
不一致返回 `412` 且不写入。请重新查询并由用户确认，绝不移除条件重试。
旧网关可能丢弃该头，旧节点可能忽略该头；先升级权威端和网关，再启用条件领取客户端。

**MCP**：目前尚无结算工具。接入时仅传 `seasonId` 和显式领取意图；沿用
[正式会话](../tools/README.md) 的 `ARENA_SEASON_AUTH_FILE`，在受信进程内确认
`Season.list().joinMode === "edge"` 后，仅向配置的同源路径发送 `Origin` 和 `Cookie`，
禁止重定向，不把凭据放入工具参数或输出。不要用席位 handle/Bearer 代替账户认证。
浏览器缺少 Origin 时，只允许带 `Sec-Fetch-Site: same-origin` 的 GET；POST 必须匹配 Origin。

- `pending` 可领；`claimed` 展示 `receiptId`、`claimedAt`（Unix 秒）、`score` 和 `rank`。
  重试、换设备返回原凭据；`blocked` 显示待复核，保留 `evidenceId`、`currentEvidenceId`。
  **领取只确认成绩，不发放资产。**
- `401` 重新认证，`404` 无本人凭据，`409` 等终局封存，`503` 稍后重查同一场，不能换分片补领。
- `ARENA_TEST_AUTHORITY=/绝对路径/skyscraper-arena-server node --test *.test.mjs`：
  仅本机模拟身份，需支持条件领取的节点。双节点用例将隔离测试存档移到末拍前，
  节点自行结算、封存后验证切号和证据不匹配均不落盘、重启和跨设备幂等领取。
