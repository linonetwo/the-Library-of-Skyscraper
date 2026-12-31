# 持续战区 · 可选的正式席位

这是[战区入场](season-api.md)与部署方身份网关之间的接口，不是登录服务。不连接 Steam、OAuth 或其他真实账号平台。训练局、脚本作者权限和已有匿名 Bearer 不变。

## 客户端 / MCP

- 默认不配置密钥。匿名短赛仍是每次 `POST /api/seasons/{id}/join` 创建一个席位；客户端自己保存返回的 Bearer。
- 受信模式下 `GET /api/seasons` 顶层多出 `joinMode:"edge"`。由玩家先在部署方完成认证，**经网关**向原 `/join` 发无正文 POST。客户端不传账号，不持有签名密钥。在新设备上重复这一步即可恢复。不要把返回的票据写入 URL、公共缓存、日志或 MCP 对话。
- 两种模式都返回 `200`、`Cache-Control: no-store` 和 `{"seasonId":"test-120","playerId":"p1","token":"…"}`。`token` 当作不透明字符串。后续请求仍用 `Authorization: Bearer <token>`，代理头不能直接读取状态或发布脚本。
- 同一账号同一场并发加入、换设备、重启后再次加入均返回相同的玩家与 Bearer，不踢掉其他设备。满员、锁定、忙碌、已结算但尚未归档时，UI 应保留“恢复席位”。新玩家不能借此绕过原准入；结算后仍禁止修改规则。
- `401`：缺失、过期、重复、非法或验签失败的代理头；匿名服务也拒绝带保留代理头的入场请求。`409`：不允许新入场。`503`：服务恢复或落盘异常，稍后重试。已归档场次 `404`。

## 部署契约

服务端进程启动时读取两个不同的随机密钥，均为 **32 字节、Base64URL 无填充**（43 个字符）。例如由密钥管理系统分别生成，或分别用 Node 的 `crypto.randomBytes(32).toString('base64url')` 生成。不要使用示例测试密钥。

|变量|持有者|用途|
|---|---|---|
|`ARENA_SEASON_EDGE_KEY`|网关和服务端|验证网关签名；两端同步轮换|
|`ARENA_SEASON_SEAT_KEY`|仅服务端|按场次和账户恢复同一票据；跨重启保持稳定，单独备份|

只配一个、相同、全零或编码不正确会启动失败。首次启用时在赛季存档目录写入席位密钥指纹 `seat-key.sha256`。默认分片的目录为 `seasons/<profile>/`，非零分片为 `seasons/<profile>-<shard>/`。连同对应分片的存档一起备份该文件；此后误换席位密钥或撤掉配置会拒绝启动。不同部署不要共用密钥。建议正式赛使用单独的数据目录；旧匿名席位不能通过声明账号认领。客户端退出登录应清理所存 Bearer；本实现不撤销已发票据，登出网关也不会使旧 Bearer 自动失效。

网关负责认证、检查请求来源和 CSRF、防止跨站读取、限流、屏蔽直连后端，并通过私网受保护链路（例如 mTLS）转发。**先删除外部传入的全部同名头（包括重复值），再用可信会话生成下列三个头**。不要透传查询串中的账号、昵称、`X-Forwarded-User` 或未校验的客户端头。网关不缓存响应，也不记录或回显这三个头。签名在有效期内可重复使用，不能暴露给浏览器。边缘与服务端各自做授权检查，参见 [OWASP 网关边界说明](https://cheatsheetseries.owasp.org/cheatsheets/Microservices_Security_Cheat_Sheet.html#edge-level-authorization)。

```js
// Node 网关端。subject 来自已认证的会话，不是请求参数。
import { createHmac } from 'node:crypto';

function joinHeaders(seasonId, subject, edgeKey, seconds = Math.floor(Date.now() / 1000)) {
  if (!/^[a-zA-Z0-9-]+$/.test(seasonId) || !/^[a-zA-Z0-9._:@-]{1,128}$/.test(subject))
    throw new Error('invalid season or account');
  const path = `/api/seasons/${seasonId}/join`;
  const payload = ['arena-season-join-v1', 'POST', path, String(seconds), subject].join('\n');
  return {
    'X-Arena-Account': subject,
    'X-Arena-Timestamp': String(seconds),
    'X-Arena-Signature': createHmac('sha256', Buffer.from(edgeKey, 'base64url'))
      .update(payload, 'utf8').digest('base64url'),
  };
}
```

账户标识区分大小写，须稳定、不可重新分配、在该部署内唯一（多身份源请带发行方命名空间）。时间为正整数 Unix 秒，双方时钟偏差最多 30 秒。签名绑定方法和规范路径，无查询串、无结尾换行。互通测试：`seasonId=test-120`、`subject=issuer:user-7`、`seconds=150`、测试密钥为 32 个值为 `1` 的字节，签名为 `FM0B_IY2y6nnYwqUrRMcyQf-hXbFSlzcgOamQocizJY`。

恢复使用独立的 HMAC-SHA256 密钥和域，现有 `tickets` 只保存 Bearer 摘要 → 玩家 ID；不新增账户表或存档格式。验签后在读锁内查摘要，命中直接返回；未命中时在写锁内再次查重，再走原准入与 `Join` 日志。每个赛制分片目录只允许一个权威写进程，幂等范围不跨独立副本。

## 终局凭据：查询与领取

`GET /api/seasons/{id}/settlement` 查询本人凭据，`POST` 同一路径幂等领取。两者均无业务参数；领取只确认成绩，不发资产、不修改积分。匿名玩家仍走原战报接口。已归档场次无需重新加入；换设备后经同一受信账户认证即可，单独的 Bearer 不能领。

网页确认前把刚展示的 `receiptId` 与 `evidenceId` 用句点连接并加双引号，在 POST 发送
`If-Match: "<receiptId>.<evidenceId>"`，网关原样转发。权威服按当前账户和已封存战报现场比对，
匹配才确认这一份。切换账号或成绩更正返回 `412`，界面重新查询并请玩家再次确认。旧调用方省略此头时沿用原有领取方式。

网关需为该路径单独启用身份校验、去除外部身份头、校验来源并防 CSRF，按上文三个头和算法签下列内容。`method` 为 `GET` 或 `POST`，`seasonId` 须包含原场次的分片。只签 `/join` 的网关尚不能使用这个接口，三种签名不可互换。

```js
const path = `/api/seasons/${seasonId}/settlement`;
const payload = ['arena-season-settlement-v1', method, path, String(seconds), subject].join('\n');
```

成功返回 `200`、`Cache-Control: no-store`，示例省略摘要中段：

```json
{
  "seasonId": "test-0", "playerId": "p1", "throughTick": 600,
  "settlementVersion": 1, "rank": 1, "score": 15,
  "breakdown": { "deliveries": 15, "control": 0, "combat": 0, "objective": 0 },
  "state": "pending", "receiptId": "13…74", "evidenceId": "92…fc", "claimedAt": null
}
```

- `pending`：成绩已封存，尚未领取。查询不创建领取记录。`claimed`：已领取，`claimedAt` 为首次领取的 Unix 秒。并发和重试返回同一份记录。
- `blocked`：已领后封存成绩发生变化。仍返回原凭据、原 `evidenceId`，另附 `currentEvidenceId` 供复核。不得按新版本重新发放；后续更正应另记关联原凭据的差额和原因，不能覆盖旧账。
- `400` 自报参数，`401` 缺少有效受信身份，`404` 场次不存在或无本人卡片，`409` 未到终局或尚未封存，`503` 证据不一致或存储故障。先恢复存储再重试，不要删除已有记录。

将 `seasons/<namespace>/<id>.receipts/` 与终局快照、`.results` 和席位密钥一同备份。每个账户每场一个文件，以稳定的场次与席位摘要定位，和可能重建的战报分离。文件系统需支持同目录硬链接；崩溃遗留的 `.pending` 不是凭据。仅在隔离临时目录使用模拟身份验证：在 `arena/server` 运行 `cargo test --locked --test season_identity`。
