# 持续战区 · 三层厅内视图

把 `/layout/` 编辑器导出的 JSON 文件路径传给 `ARENA_SEASON_LAYOUT`。启动时读 `recipe`、`seed`、`fill`，新场在出现在目录前落盘冻结它们。相机位置和编辑层只影响编辑器。省略文件使用共享配方，种子取开场时间。即使在首位玩家入场前重启，邀请中的场次仍可按原配方和容量恢复。

`GET /api/seasons/{id}/rooms/pcg%3A4%3A0/hall` 使用本队 Bearer。地址取自本拍 `state.rooms[].id`，视野之外返回 404。战略邻接仍由六边网格决定；同址的三个 PCG 层分别采样固定、开局或探索模块，`extraLinksPct` 属于平面路网编辑，不改变战区移动规则。

`atrium-v1` 以毫米给出 `width/depth/storey`；`well` 在 F1/F2 开口，`bridge` 在 F1，两个 `stairs` 沿 +y 上升，`vent` 贯通三层。`furniture` 以 `(x,y,z)` 为落点；z 为离底层的高度。以 `layoutId` 复用静态几何，以 `tick` 更新 `actors`。队员站位是现阶段的驻留队形，战斗仍由房间级结算。镜头切层只改变展示。

脚本每拍用 `climb` 选择同厅目标：`hall:ground` 底层集合点、`hall:bridge` 一层高的中桥、`hall:upper` 两层高的井边回廊。可以随时反向，省略该成员的命令即可停留。沿途 `actor.hallPosition` 为毫米坐标，`hallSurface` 为 `stair`、`floor` 或 `bridge`；回到底层集合点后两者省略。普通地面操作会先沿路返回。逐拍轨迹保留起止位置和实际目标。

```ts
import type { RuleContext, RuleDecisionResult } from '@skyscraper/arena-script-sdk';

export function decide(ctx: RuleContext): RuleDecisionResult {
  const scout = ctx.squad.actors.find(a => a.role === "scout")!;
  return { intents: [{
    type: "climb", actorId: scout.id, edgeId: "hall:upper", priority: 50
  }] };
}
```
