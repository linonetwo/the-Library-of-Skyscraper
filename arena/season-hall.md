# 持续战区 · 三层厅内视图

把 `/layout/` 编辑器导出的 JSON 文件路径传给 `ARENA_SEASON_LAYOUT`。启动时读 `recipe`、`seed`、`fill`，新场在出现在目录前落盘冻结它们。相机位置和编辑层只影响编辑器。省略文件使用共享配方，种子取开场时间。即使在首位玩家入场前重启，邀请中的场次仍可按原配方和容量恢复。

`GET /api/seasons/{id}/rooms/pcg%3A4%3A0/hall` 使用本队 Bearer。地址取自本拍 `state.rooms[].id`，视野之外返回 404。战略邻接仍由六边网格决定；同址的三个 PCG 层分别采样固定、开局或探索模块，`extraLinksPct` 属于平面路网编辑，不改变战区移动规则。

`atrium-v1` 以毫米给出 `width/depth/storey`；`well` 在 F1/F2 开口，`bridge` 在 F1，两个 `stairs` 沿 +y 上升，`vent` 贯通三层。`furniture` 以 `(x,y,z)` 为落点；z 为离底层的高度。以 `layoutId` 复用静态几何；`actors` 按本队和 `tick` 刷新，不能在不同观察者之间复用。镜头切层只改变展示。

## 站位、观察和射击

- `/hall.actors[]` 的 `x/y/z` 为脚点，`surface` 为实际支撑面。地面站位由席位编号和角色决定，前 256 个玩家席位各有三个固定位置，机器人使用错开的格子。更大的编号循环使用格子。进出、倒地或隐藏的其他人不会改变静止者的脚点。上楼从实际脚点分五步到首个转角，沿原路返回，不改变原路线总拍数。
- 新局在二层两个转角之间逐步展开，到 `hall:bridge` 后按固定席号分左、右、中三列（中心 x 约 17400、18600、18000），离开后逐步收回。斥候、采集、守卫的 y 仍为 14400、15000、15600。桥心所有脚点落在 1320 × 1200 毫米内，对角小于 1800 毫米；同桥近战仍成立。桥外照实际距离、视线和掩体判定。开局时冻结版本；旧局重启、后加入者沿用原坐标。
- 占位区不是独占格。拥挤时只聚合当前 `/hall` 可见、同层同面且投影过近的成员，显示人数，展开后按 `actor.id` 选择真实目标。不要用代表成员替代所选 ID，也不要移动命中端点。丢失视野即移除该成员。
- 房间仍按两圈战略视野开放。没有本队同厅活人或本队驻塔时，只能看到脚点 `z === 0` 的敌人，包括正走向楼梯和下楼已落地的人。厅内有观察者时，任一本队活人或本队驻塔能直视目标即可共享；塔不扩大可请求的房间范围。`state`、脚本、`/hall` 使用同一敌方接触判定。
- 看到不等于能打中。先战斗后移动；攻击须同室，保留基地保护。本人眼高为脚点上 1600 毫米，塔的视点和射点均为 `(18000,15000,3200)`。队友登桥后能看见桥上的敌人，桥下守卫射击仍可能被桥板挡住。不可见敌人不能作为脚本目标；可见但被遮挡的攻击记入本队轨迹 `blockedReason: "cover"`，不扣血。该字段不指明遮挡材质。仅带 `cover` 的家具参与挡线。
- `World::clear_shot(a,b)`、`World::tower_shot(a)` 及观察统一经 `World::clear_line(id,from,to,channel)`。端点已是射点或视点，`Sight` 与 `Projectile` 分别调用同一几何的不同通道。步行仍走 `Walk`。房间专属掩体可在 `clear_line` 叠加，不要在调用方按楼层跳过它。

## 脚本与轨迹

在启用家具的新局，还可以停在二层西端 `hall:west` 或东端 `hall:east`。从该处向中桥走四拍可绕出屏障。两端分别在西梯出口、东梯入口内侧；先前存档仍可停靠，保留原先空旷的转角。`/hall` 的 `furniture` 数组中带 `cover` 的条目给出对应停靠点，`size` 是沿世界 X、Y、Z 三轴的毫米尺寸，锚点在底面中心。书架或蒸汽设备实体统一遮挡视线与射线。`fill: 0` 保持空场。

脚本每拍用 `climb` 选择同厅目标：`hall:ground` 底层集合点、`hall:bridge` 一层高的中桥、`hall:upper` 两层高的井边回廊。可以随时反向，省略该成员的命令即可停留。沿途 `actor.hallPosition` 为毫米坐标，`hallSurface` 为 `stair`、`floor` 或 `bridge`；回到底层集合点后两者省略。普通地面操作会先沿路返回。逐拍轨迹保留起止位置和实际目标。

个人 `/state.actors` 沿途只附带可选 `hallStep`，不要据此推断层高或射线。展示脚点用同一拍的 `/hall`。轨迹中采用的攀爬意图形如 `{"type":"climb","target":"bridge"}`。

```ts
import type { RuleContext, RuleDecisionResult } from '@skyscraper/arena-script-sdk';

export function decide(ctx: RuleContext): RuleDecisionResult {
  const scout = ctx.squad.actors.find(a => a.role === "scout")!;
  return { intents: [{
    type: "climb", actorId: scout.id, edgeId: "hall:upper", priority: 50
  }] };
}
```
