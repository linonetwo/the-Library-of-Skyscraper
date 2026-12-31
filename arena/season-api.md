# 持续战区 · v0.8 开发接口

与训练局共享编译器和脚本运行器；外层以房间为单位调度。时间戳为 Unix 秒。`GET /api/seasons` → `{now, nextOpen, seasons: Season[]}`。`POST /api/seasons/{id}/join` 无正文 → `{seasonId, playerId, token}`。此后均带 `Authorization: Bearer <token>`，以 `seasonId` 恢复席位。错误为 `{error: string}`。

```ts
type Season = {id:string, opensAt:number, endsAt:number, phase:'opening'|'expansion'|'conflict'|'settled', tick:number, tickSeconds:number, players:number, capacity:number}
type Room = {id:string, q:number, r:number, kind:'base'|'resource'|'shelf'|'hall'|'core', resources:number, owner:string|null, tower:number}
type Actor = {id:string, owner:string, roomId:string, hp:number, cargo:number, state:string}
type Plan = {preset:'gather'|'expand'|'defend', target:string|null}
type State = {
  season:Season, player:{id:string, home:string, materials:number, score:number, plan:Plan},
  rooms:Room[], actors:Actor[], standings:{id:string, score:number, rank:number}[],
  events:{tick:number, kind:string, message:string}[],
  script:{sourceHash:string, publishedAtTick:number, lastError:string|null}|null
}
```

`GET /api/seasons/{id}/state` → State。轮询按 `tickSeconds`；房间为轴坐标、仅返回己方可见区域。己方 3 人、生命 100、携带 10，塔耐久 100。`POST /api/seasons/{id}/plan` 提交 Plan，切回预制策略，`target` 可用已见房间或 null 自动。`POST /api/seasons/{id}/scripts` 提交 `{files:{"main.ts": "..."},entry:"main.ts"}` 发布并启用。两种写入均返回更新的 State。`GET /api/seasons/{id}/scripts` → 当前项目或 null。

同一场次、同一队的脚本按服务端鉴权登记顺序取最新请求。之后成功提交的计划（包括重复选择原计划）或新登记的脚本请求会使旧编译失效；旧编译成功返回时若已过期，响应 `409`，不会覆盖当前策略。新脚本编译失败不会改变已生效的策略，也不会重新启用更早的在途请求。其他队伍及其他场次互不影响。

脚本沿用 `export function decide(ctx)`，`ctx.player` 同上，`ctx.squad.actors` 是己方，`ctx.world.rooms/actors` 同 State。返回 `{intents, memoryPatch?}`，每人取最高优先级的一条。支持 `move`（roomId，走向可见目标，一次一格）、`gather`、`deliver`、`attack`（targetId）、`claim`（roomId）、`build`（roomId，kind:'tower'）、`repair`（buildingId 为塔所在房间 id）。每项均需 actorId 和数字 priority。
