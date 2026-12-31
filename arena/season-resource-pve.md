# 测试战区：资源点预警、护送和反击

仅新建的 `ARENA_SEASON_PROFILE=test` 场次（含分片）在 `ARENA_SEASON_RESOURCE_PVE=1` 时启用。默认关，`short`、`official` 忽略。规则和进度存在本场权威存档中；重启改开关不会改变已创建的场次。用独立数据目录或等下一场，勿覆盖进行中的档。

## 实玩

第一席出生在 `pcg:4:0`。到 `pcg:5:0` 采集会触发资源点扰动，`pcg:3:0` 可安全采运。可在 [战区接口](season-api.md) 提交 `POST /api/seasons/{id}/plan`：

```json
{"preset":"gather","target":"pcg:5:0"}
```

也可把 [season-resource.ts](script-sdk/examples/season-resource.ts) 作为 `main.ts` 试跑和发布。两人采运，守卫护送；预警即撤货，不靠预猜 ID 下令。若从新局空点同步出发，移动、采集后两人各携带 5；再两拍运回，守卫独自挡住反击。其他队或已有在途任务会改变实际时间。

## 观测和结算

- 对所有队合计实际从该点采出的 10 份触发一次（含研读装货）。库存不足只记实取量。`GET /api/seasons/{id}/state` 的可见 `rooms[].pve`、`GET /api/seasons/{id}/rooms/pcg:5:0/hall` 的 `pve` 及 `ctx.world.rooms[].pve` 同源。常驻标记为 `{"trigger":"resource_pressure","threshold":10}`，预警中额外带 `spawnAtTick`。不提供暗处单位、进度或冷却倒计时。
- 若首次警告见于拍 T，T 和 T+1 都可改道。T+2 的观测首次出现守卫；看见后才结算第一次攻击。地图和书厅从可见 `actors` 取 `owner === "pve"`、`role === "guard"`，书厅脚点 `(19200,15000,0)` mm。TS 也可用 `ctx.world.enemies?.find(e => e.pve)`。`attack.targetId` 使用观测到的 `id`；本版不对守卫施法。预览只读本队视野，不推进时钟。
- 一个守卫 80 HP，每拍对同室有视线且可射击的一个目标普通攻击 20，优先迎击守卫，再看上一拍攻击状态、带货及 ID。不会跨房追击。队员和塔按原规则还击，战斗先于物流。同拍倒地不取消已发攻击，仍清货并走原复归。守卫不占席位、不阻断驻防收益、不计击倒分；若其为主要伤害来源，不把击倒分顺延给其他队。
- `/timeline` 的 `frames[].actors[].pveHit` 只给实际受击队员，包含当时可见的 `source` 和实际 `damage`。书厅 `events` 沿用最近可见命中规则。守卫死亡或在场 30 拍后离开，冷却 24 拍；期间采集不预充。新一轮重新累计，使用新 ID。

复测：在 `arena/server` 配好脚本工具链、`ARENA_SCRIPT_RUNNER`，执行 `cargo test --locked --bin skyscraper-arena-server seasons:: -- --include-ignored`。本次只覆盖单个固定资源点；无跨房巡逻、建筑反击、书架或核心守卫。
