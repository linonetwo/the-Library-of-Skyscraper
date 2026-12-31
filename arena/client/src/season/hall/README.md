# 战区书厅

在 `?view=season` 加入战区，点一个可见房间，选择「进入书厅」。需要提供
`GET /api/seasons/{id}/rooms/{room}/hall` 的服务端。用独立端口联调：

```sh
cd arena/client
ARENA_PROXY_TARGET=http://127.0.0.1:37645 npm run dev -- --host 127.0.0.1 --port 5454 --strictPort
```

将 `37645` 换成实际本地服务端口。`HallEntry` 使用同一席位、跟随战区
tick 查阅整份 `atrium-v1`；地图不可见或厅内返回 404 时退出。不发送移动、
订单或生成请求。`model` 使用毫米，`art` 采用 128×64 地砖及 #309
`rooms.css` 的 `--figure` / `--cape`。采集持箱，防守提灯，侦察使用
`spells/demo/cast-cels.webp` 的侧身持杖静止帧。配色和轮廓在载入时生成，
不改原图，也不偏移脚点。

## 跨层跟随

使用支持 `climb` 的战区服务端，在「规则」发布以下 `main.ts`，然后点小队中
任一成员所在房间，选择「进入书厅」。目的地可换成 `hall:bridge` 或
`hall:ground`。这是测试席位的真实指令，画布本身不会发布脚本。

```ts
import type { RuleContext, RuleDecisionResult } from "@skyscraper/arena-script-sdk";
export function decide(ctx: RuleContext): RuleDecisionResult {
  return { intents: ctx.squad.actors.map(actor => ({
    type: "climb", actorId: actor.id, edgeId: "hall:upper", priority: 50,
  })) };
}
```

`motion.ts` 只在已经收到的相邻位置间插值，最多滞后一拍，不外推。
支持 #331 集合点往返的连续地面斜步；漏一拍只允许同轴直段及同坡度梯段。
换房、换人、漏刻转角和更长的缺口直接对齐新快照。`surface` 区分楼梯和桥。
`sprites.ts` 复用静态全身
图分腿形变，不是新的八向行走图集。在 `arena/client` 下可单跑
`node --test src/season/hall/*.test.mjs`。

## 掩体与命中

- 仅在家具含 `cover` 和有效 `size: [X, Y, Z]` 时按世界轴绘制柜体，
  `x, y` 是底面中心，`z` 是底面高度。角色在同层且被挡时柜体渐隐，
  保留占地边框。碰撞、视线与命中都由服务端决定。
- `events` 是当前席位可见的短历史。客户端首帧不回放；新事件按 `id`
  去重、同目标合计一次。仅当本刻 `source` 和 `target` 仍在厅内同层时，
  按服务端的 `melee` / `shot` 画方向，不在客户端用距离猜测。
- 缺少来源、塔击、漏刻只给目标受击；目标离厅即撤掉。旧接口没有 `events`
  时只比较连续可见的 HP。若服务端已过滤事件，不根据他人 HP 补画交锋。

## 验收

- 选有我方队员的房间。点击人物跟随，底栏切换队员，位置、状态和生命跟随
  服务器快照。无队员时看中心。拖拽、滚轮和双指手势进入自由观察。
- 手动切换 1/2/3 层，确认新一刻不抢镜头。二层有桥，三层留空，
  上层可见对应楼梯洞和风井。整厅键取远景；队员键恢复近景。
- 在手机竖屏查看底栏与层级按钮，点「战略图」或按 Escape 返回原选区。
  切到视野外后不再显示上次的演员或继续请求。无服务端时不能用示意数据替代。
