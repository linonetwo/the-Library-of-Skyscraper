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

`framing.ts` 仅在跟随时将视线偏向近处可见的同队成员，剖切高度始终取
跟随者脚点。桥面三人并排时，跟随者绕脚点最多收小 5%，其他队员最多 14%，点选、
手杖与受击位置同步缩放，世界坐标和墨印落点不动。`inlay.ts` 的拼木和
石缝纹样按楼板裁剪并缓存复用，不新增碰撞体或占地。
立柱在相邻扶手间只绘制一次；与人物轮廓重叠的栏杆先画，边缘随距离淡出。
`footing.ts` 与楼梯共用踏步数，双靴和接触阴影分别贴合踏面，选中圈投影到坡面。

## 掩体与命中

- 仅在家具含 `cover` 和有效 `size: [X, Y, Z]` 时按世界轴绘制柜体，
  `x, y` 是底面中心，`z` 是底面高度。角色在同层且被挡时柜体渐隐，
  保留占地边框。碰撞、视线与命中都由服务端决定。
- `events` 是当前席位可见的短历史。客户端首帧不回放；新事件按 `id`
  去重、同目标合计一次。仅当本刻 `source` 和 `target` 仍在厅内同层时，
  按服务端的 `melee` / `shot` 画方向，不在客户端用距离猜测。
- 缺少来源、塔击、漏刻只给目标受击；目标离厅即撤掉。旧接口没有 `events`
  时只比较连续可见的 HP。若服务端已过滤事件，不根据他人 HP 补画交锋。

## 墨印

服务端需在同一 `/hall` 提供 `casts`。使用两个不同席位，防守与目标在同厅
3 米内，让规则提交 `type: "cast", skillId: "ink-strike", actorId, targetId, priority`。
在双方各自看到的快照中按 `castId` 核对 `started` 和结算，不从规则、能量、
当前动作或生命推断施法。没有 `casts` 时保持普通战斗，不载入法杖。

- `ink/cues.ts` 消费最近四拍，首进只恢复未到释放拍的蓄力。拒绝无图，
  打断仅在可见防守员处折笔；释放须有可见目标、历史落点和实际伤害才盖印。
  隐去来源时不补方向。切换房间和重连不补演旧命中。
- `ink/staff.ts` 只取既有八方向 `cast` 的前后杖、握持手及逐帧锚点，映射到
  防守员手掌。`ink/marks.ts` 在人物排序中画杖，方印在同层地板裁剪区内画，
  梯面按对应坡度单独投影。上层、桥和剖面仍由书厅画布遮挡。
- `ink/pigment.ts` 共用 `spells/programs.ts` 的 `inkStamp`；`tiles.ts` 只开一个
  WebGL2 上下文，墨印、步法、慢网按需编译，分别占 64、64、16 格，合用一张
  1920×1920 RGBA 图集（约 14.1 MiB）。无第二个可见画布，
  不是 Pixi 三维深度通道。无 WebGL2/上下文丢失时标记 `data-shader-fallback`，
  用静态轮廓降级；恢复后按当前拍重建。低动效模式保留姿态、折笔和方印。

## 步法

`blink/cues.ts` 只接收同一房间 `/hall.casts[]` 中可见守卫的 `skillId: "blink"`。
两拍 `started` 在原位开页；只有本拍 `released` 的 `impact` 与本人当前脚点
一致才按成功播放。`destination` 是计划，不是结果。`rejected`、`interrupted`
只在原地向下合页；不读个人失败原因，不产生攻击、伤害数字或墨印。
初入房间、丢失可见性、旧回执均不补播瞬移。漏过释放拍时也不做跨点走路插值。
仅当同席上一观察已看到本次起咏，恰好漏过终态拍，或其关键帧在绘出前被下一拍
替换，才在终态 +1 的前半拍补一次收势。成功只画匹配当前脚点的落点页，不补原处
剪影；拒绝或打断只在仍匹配的原位合页。同拍刷新不重置时钟，已画过的结果不重播。

`blink/foldPages.ts` 在原处与落点独立翻转页缘、折角和书脊狭缝。两个位置均按
楼层与掩体排序，不连射线。复用守卫贴图和原法杖握点，旧剪影先收、再展开新剪影。
低动效保留静态页形与真实脚点；无 WebGL2 时画折页轮廓，标记 `data-shader-fallback="blink"`。

复现：`node --test src/season/hall/*.test.mjs src/spells/*.test.mjs`。其中
`blink.test.mjs` 使用桥心 p1 守卫第 29 → 30 步的固定样本。接入支持步法的短赛服务端时，
在西侧书架鉴定，再从 `ctx.world.blink.landings` 选择登记点 id 施法；
在 `/hall` 逐拍比对脚点与回执。旧服不需要新增字段或开关。

## 慢网

`slow-net` 的起咏、释放和打断只驱动守卫持杖动作。`net/tensionNet.ts` 仅按
当前 `/hall.nets` 在 `[startTick, untilTick)` 内织网，在楼板已有裁剪区内再按
同层 `polygon` 裁切。只对 `affected` 中可见、存活的 `owner: "pve"` 在当前脚点
收束，重叠不重复。减少动效时保留静态交织网，缺 WebGL2 时使用同边界线框。
`node --test src/season/hall/net.test.mjs` 可单独回归可见性与时间边界。

## 穿井书箭

只读 `atrium-v1.casts` 中 `folio-bolt / quillFlight-v1` 的本席授权片段。
起咏在原持杖手折羽，出手不代表命中。飞行使用相邻**已结算**拍之间的
`segment`，最多落后展示一拍。缺段不补线，不查现在的目标位置。
实扣只在到达记录的命中点后出现；撞板折断，射尽消隐。

`bolt/pass.ts` 在当前箭头附近建有界 WebGL2 深度通道，不占用三个平面法术的
图集。毫米世界三角形和按实际人物图块裁切的轮廓写深度，透明羽片与数字
只读深度。结果按书厅原镜头合回唯一可见的 2D 画布，不改变权威命中。
WebGL2 失败时标记 `data-shader-fallback="folio-bolt"`，退回层内简笔轮廓。

在 `arena/client` 下运行 `node --test src/season/hall/*.test.mjs`。
另在带 `esbuild`、`playwright` 及 Chromium 的开发环境中显式运行
`node tests/bolt/run.mjs /path/to/shots`。只编译书厅绘制入口，不需启动服务或整包构建。
`tests/bolt/fixture.mjs` 使用固定观测，不是联机战果。桌面和 390px 对照同机位
像素：4 米固定场的 A/B 遮挡、5 米实桥下的连续片段、斜梯、柜体、角色透明裁切。
软件 WebGL2 可验编译与遮挡，不能据此认定真机性能达标。

## 书架

需要 #355 的服务端、SDK 和脚本工具链。让携带材料的队员进入有书架的研读室或核心，在
「进入书厅」中点「二层 · 西侧书架」定位，再点柜顶的书本。若书架已在画面内，直接点书本。
退出抽屉用关闭键或 Escape。无 `state.pages`、没有本队活人在场、家具种类或位置不符时不显示入口。

- **查阅**：复制当前步骤的 TS，在「规则」中试跑。执行者从本房间沿西梯走到平台才读到原文。
- **鉴定**：需要执行者随身的 3 份材料，成功后才显示调用条件。原文沿用本局的到期刻，复制不续期。
- **调用**：原样使用当前 `key`，`invokePage` 与 `intents` 同级。需要另外的材料和算力。
  配方是当前条件，实得以本队最近回执的 `supplies` 为准，生产不计交付分。受阻时检查原因与实耗。

抽屉不写入队列、不发布脚本。所复制的是单步独立 `main.ts`，不会给其他成员下令；
发布它会替换当前规则，请先保存自己的代码。完整采运流程见 SDK 的 `examples/season-pages.ts`。
翻页只在本次入厅后收到有效新回执时播放；低动效模式和历史回执只看文本。可单跑
`node --test src/season/hall/pages.test.mjs`。

## 验收

- 选有我方队员的房间。点击人物跟随，底栏切换队员，位置、状态和生命跟随
  服务器快照。无队员时看中心。拖拽、滚轮和双指手势进入自由观察。
- 手动切换 1/2/3 层，确认新一刻不抢镜头。二层有桥，三层留空，
  上层可见对应楼梯洞和风井。整厅键取远景；队员键恢复近景。
- 在手机竖屏查看底栏与层级按钮，点「战略图」或按 Escape 返回原选区。
  切到视野外后不再显示上次的演员或继续请求。无服务端时不能用示意数据替代。
