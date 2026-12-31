# 测试战区：资源点、研读书架与核心守卫

仅新建的 `ARENA_SEASON_PROFILE=test` 场次（含分片）可用。`ARENA_SEASON_PVE=1` 开启三类触发；只设旧开关 `ARENA_SEASON_RESOURCE_PVE=1` 仍仅开放资源点。默认关，`short`、`official` 忽略。用独立数据目录或等下一场，勿覆盖进行中的档。

## 实玩

第一席出生在 `pcg:4:0`。到 `pcg:5:0` 采集会触发资源点扰动，`pcg:3:0` 可安全采运。可在 [战区接口](season-api.md) 提交 `POST /api/seasons/{id}/plan`：

```json
{"preset":"gather","target":"pcg:5:0"}
```

也可把 [season-resource.ts](script-sdk/examples/season-resource.ts) 作为 `main.ts` 试跑和发布。两人采运，守卫护送；预警即撤货，不靠预猜 ID 下令。若从新局空点同步出发，移动、采集后两人各携带 5；再两拍运回，守卫独自挡住反击。其他队或已有在途任务会改变实际时间。

扩张期（测试局第 200–399 拍）可改用 `{"preset":"expand","target":"pcg:4:1","study":"combat"}`。侦察员需先运料、控制书架且能付清[研读成本](season-economy.md)。每座普通书架按全场首次在扩张期成功研读预警一次，不倒扣本次成果；争夺、缺料、重复研读和预览均不触发。冲突期（400–599 拍）可改为 `{"preset":"expand","target":"pcg:0:0"}` 争核心。核心按阶段和冷却周期预警，不叠加研读触发，不预告结算后才出场的守卫。

## 观测和结算

`GET /api/seasons/{id}/state` 的可见 `rooms[].pve`、`GET /api/seasons/{id}/rooms/{room}/hall` 的 `pve` 及 `ctx.world.rooms[].pve` 同源。常驻标记只说明触发条件，预警中额外带 `spawnAtTick`。不提供暗处单位、进度、书架是否已触发或冷却倒计时。

| 房间 | `trigger` | `threshold` | 预警条件 |
| --- | --- | --- | --- |
| `pcg:5:0` | `resource_pressure` | 10 | 所有队累计实取 10 份，含研读装货 |
| 普通书架 | `research_started` | 1 | 扩张期首次研读扣款成功，非提交意图 |
| `pcg:0:0` | `time` | 1 | 进入冲突期，之后每次冷却结束 |

- 若首次警告见于拍 T，T 和 T+1 都可改道。T+2 的观测首次出现守卫；看见后才结算第一次攻击。地图和书厅从可见 `actors` 取 `owner === "pve"`、`role === "guard"`，初始脚点 `(19200,15000,0)` mm。TS 也可用 `ctx.world.enemies?.find(e => e.pve)`。`attack.targetId` 使用观测到的 `id`；启用[书箭](season-bolt.md)后还可从 `ctx.world.folioBolt.targets` 选取射击目标。预览只读本队视野，不推进时钟。
- 新启用 PvE 的测试局，守卫攻击后可向本拍目标迈一步。法术释放、伤害结算后、玩家行动前复查双方存活及同室、同层、同表面、视线、射线和步行连通；不跨层、不绕墙、目标倒地不另选。每拍最多 1000 mm，近身保留 1000 mm 间距。`hall.actors[].x/y/z` 与 TS 的 `world.enemies[].worldPosition` 均读当前脚点。只存当前位置，不存追击目标；缺 `resource_pve.mobile` 的旧局保持固定脚点。`World::pve_speed` 返回千分比，当前为 1000，留给地表效果接入。
- 一个守卫 80 HP，每拍对同室有视线且可射击的一个目标普通攻击 20，优先迎击守卫，再看上一拍攻击状态、带货及 ID。不会跨房追击。队员和塔按原规则还击，战斗先于物流。同拍倒地不取消已发攻击，仍清货并走原复归。守卫不占席位、不阻断驻防收益、不计击倒分；若其为主要伤害来源，不把击倒分顺延给其他队。
- `/timeline` 的 `frames[].actors[].pveHit` 只给实际受击队员，包含当时可见的 `source` 和实际 `damage`。书厅 `events` 沿用最近可见命中规则。守卫死亡或在场 30 拍后离开，冷却 24 拍；期间采集不预充。新一轮重新累计，使用新 ID。

- 每房间最多一个守卫。按原顺序结算队员、塔、守卫和法术，同拍按目标剩余 HP 截断。普通战斗也按每方实扣合计判定击倒归属，超杀和零伤不参与；同额沿用原有顺序。例：只剩 16 HP，玩家打 15、守卫实扣 1，玩家得 5 分；剩 31 HP 时守卫实扣 16，玩家不得分。

存档：沿用战区检查点和权威拍，按房间保存预告、守卫 ID/HP、到期拍与已触发书架。环境开关仅用于建局。旧档无 `resource_pve` 则仍关闭，缺 `resource_pve.extra` 则仍仅资源点。重载后沿用原拍数，不用墙钟重置冷却；不增设逐拍写盘。书厅短暂特效仍非持久记录。

复测（`arena/server`）：`cargo test --locked -j 2 --bin skyscraper-arena-server seasons::pve -- --test-threads=1`。配好脚本工具链和 `ARENA_SCRIPT_RUNNER` 后可用 `seasons::rules::preview::tests::resource_warning` 和 `-- --ignored --test-threads=1` 复测真实 V8。
