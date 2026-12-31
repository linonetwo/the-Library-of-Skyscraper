# 行动规则 SDK · v0 可玩切片

依据知识库《竞技场行动规则意图输出契约》《竞技场脚本运行时API与沙盒上下文》
和《竞技场脚本运行时与 TypeScript 策略》，提供共享只读类型及纯函数策略示例。

```sh
cd arena/script-sdk
npm run typecheck
npm test
```

类型检查复用 `arena/client/node_modules/typescript`，严格模式、仅 ES2022 类型、零输出文件。
测试通过 Node 24 类型擦除直接调用官方示例纯函数。此包交付类型与示例；
发布时由 `script-toolchain` 编译，独立 V8 worker 执行，服务端校验并结算意图。

## v0.8 实体书架训练

在新的 `first-expedition` 训练局暂停，把 [shelf.ts](examples/shelf.ts) 原样作为
`main.ts` 发布，再步进 24 拍。采集员会前往书架所在的 `room-1`，抵达后扫描，
采集 4 份材料，花随身的 3 份实验，留下 1 份。仓库库存不承担这笔开销。
暂停不是重置：若从第 0 拍开始，第 24 拍读到 96 拍剩余效力，第 120 拍读到 0。
重复扫描、抄写、重发脚本和重启均不重置效力。示例只做实验与观察，不自动通关。

`ctx.world.shelf` 仅在开启书架的场景出现。授权规则和 `GET /shelf` 共用同一队伍的
`ShelfView`，不加入公开世界快照。`roomId`、`position`（地砖坐标）、`reachMilli`
（千分之一格）来自服务端；`experimentCost` 为当次所需随身材料数。

| 阶段 | `candidate` | `receipt` | `remainingTicks` |
|---|---|---|---|
| 未扫描 | `null` | `null` | `null` |
| 已扫描 | `{key,effectId}` | `null` | `null` |
| 已鉴定 | 原候选 | `{tick,cargoBefore,cargoAfter}` | 非负数，0 表示失效 |

用 `ShelfRuleDecisionResult` 标注 `decide` 返回值（含常规动作和 `ShelfIntentDraft`）。
`scanShelf`、`identifyShelf` 意图只需 `actorId`、`shelfId` 和 `priority`。
`key` 是原文（例如 `7·水 / β`），不是客户端可指定的效果或消耗。服务端按原有命令
检查归属、抵达、距离、每拍动作、队伍知识及材料；同一队伍不能重复扣费鉴定。
书架意图不是 `TaskKind`，不要直接复制到 `taskPatches[].task.kind`。
原 `RuleDecisionResult` 的默认类型保留旧任务映射。训练以外的规则先检查
`ctx.world.shelf` 是否存在。

### 通过 API 实玩和复盘

启动已配置 TS 工具链及 `ARENA_SCRIPT_RUNNER` 的服务端后，从 `arena/script-sdk`
用 Node 24 执行。以下路径均相对新会话，凭证只保留在当前进程：

```sh
node --input-type=module <<'JS'
import { readFile } from 'node:fs/promises';
const api = 'http://127.0.0.1:8787/api/sessions';
const {sessionId, token} = await fetch(api, {
  method:'POST', headers:{'Content-Type':'application/json'},
  body:JSON.stringify({mode:'training',scenarioId:'first-expedition',seed:42}),
}).then(r => r.json());
async function call(path, body) {
  const res = await fetch(`${api}/${sessionId}/${path}`, {
    method: body ? 'POST' : 'GET',
    headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},
    body:JSON.stringify(body),
  });
  if (!res.ok) throw Error(await res.text());
  return res.json();
}
await call('commands',{type:'pause',paused:true});
const project = {files:{'main.ts':await readFile('examples/shelf.ts','utf8')}};
const pub = await call('scripts/publish',project);
if (!pub.snapshot) throw Error(JSON.stringify(pub.compilation.diagnostics));
await call('commands',{type:'step',ticks:24});
console.log(await call('shelf'), (await call('scripts/state')).memory);
const {operations} = await call('replay');
const index = operations.findIndex(op => op.decisions?.some(d =>
  d.intents.some(i => i.type === 'identifyShelf')));
if (index < 0) throw Error('未找到实验意图，请检查训练局状态');
const compare = await call('scripts/preview',{
  operationIndex:index,initialState:'empty',a:project,b:project,
});
console.log(index,compare.context.world.shelf,compare.a.execution.decision);
JS
```

`operations[i]` 的决策前局面是 `operationIndex: i`，执行后是 `i+1`。用
`decisions[].sourceHash` 定位规则版本；可把 `b` 换成调整后的源码。A/B 用相同
历史局面和空规则记忆，不写回。规则在推进前观察，故示例写到 `memory` 的剩余拍数
比刚推进后的 `/shelf` 多 1。回放依已记录意图重算，持久化另存知识、脚本与记忆。

## 入口与当前字段

```ts
import type { RuleContext, RuleDecisionResult } from '@skyscraper/arena-script-sdk';

export function decide(ctx: RuleContext): RuleDecisionResult {
  return { intents: [] };
}
```

`decide` 同步返回 `intents`，上下文保留知识库的七个具名入口：

|入口|v0 内容|
|---|---|
|`tick`|权威模拟整数 tick|
|`player`|玩家 ID、库存建材、编目分、当前 preset 与 retreatHp|
|`squad`|己方角色、生命、位置、货物容量、纸娃娃外观|
|`world`|授权房间、角色与建筑视图；当前游戏全场共享视野|
|`tasks`|己方规则登记的任务计划，不能代替意图执行|
|`memory`|按玩家和源码版本隔离的只读 JSON 策略记忆|
|`limits`|意图、任务补丁、日志、记忆、预算提示；运行器执行配额待接入|

所有视图字段和嵌套集合均为只读类型。真正的输入授权、对象隔离及输出处理属于
运行器与模拟核心；TypeScript 类型用于开发体验。

意图包括 `move/gather/deliver/attack/capture/build/scanShelf/identifyShelf`，均带 `actorId`、`priority`
及可选 `reason`。`move` 指定 `roomId`；`build` 指定房间和 `tower/catalog`。
`deliver` 对应当前中庭交付，`capture` 对应当前编目；未来通用 `transfer/claim`
接口另行演进。`build.actorId` 是规则侧角色归因，接入时由权威动作适配器
将其映射到现有建筑命令。装备配置通过玩家换装命令管理。

## 官方示例

- `gather.ts`：采集者优先琥珀纸林，耗尽后选择其余资源节点；侦察员前往编目台，
  守卫前往遗失书库。在资源房间采集，满载或节点耗尽携货返仓，再于中庭交付。
- `defend.ts`：小队回到中庭；沿途处理当前房间敌人，携货到仓后交付。
- `explore.ts`：侦察员探索月灯书架，守卫探索旧日索引，采集者优先墨晶回廊。

`shared.ts` 组合共用的卸货、低血量回撤、满载运输、战斗、编目与中央枢纽路径逻辑。
低血量角色先回中庭，之后输出空意图等待核心恢复；零生命角色等待核心回撤恢复。
每角色每次决策至多一个意图，按优先级和角色 ID 稳定排序，再分配 `maxIntents` 额度。
无资源、已完成目标、目标争夺中可输出空意图。示例使用当前七房间拓扑和角色分工；
正式目标选择工具和长路径查询留给后续公开 API。

这些示例目前用于策略编写与动作输出测试。当前 Rust preset 系统仍负责游戏自动行动，
执行器接入时需要统一空意图、恢复、手动动作额度和意图结算语义。

## 手写 AI：按优先级组合模块

在工作台新建 `behavior.ts`，粘贴 [组合器](examples/behavior.ts)，再把
[采集返仓示例](examples/priority-gather.ts) 放入同目录的 `main.ts`。这两份文件
即可编译，SDK 只需 `import type`。在七房间训练局中，两个岗位共用 `harvest`：
货量同为 4 时，采撷师在 `room-1` 继续采集（`limit: 8`），巡书使从 `room-4`
返仓（`limit: 4`）。把第一个 `limit` 改成 4 即可让两人同时返仓。

`bindBehavior` 用 `config` 绑定模块参数，每个实例需要唯一的 `moduleId`。
`decideByPriority` 按优先级从高到低尝试匹配岗位的实例，同分按声明顺序。
`action` 或 `hold` 结束该角色本拍决策；`fallback` 和未接线的 `exit` 继续尝试下一项。
模块返回的 `memory` 按角色和实例分别保存，下一拍从 `input.memory` 读取。

## 短赛步法：选择落点与托管咏唱

在提供 `world.blink` 的场景中，从本人候选中选点。`x/y/z` 是毫米坐标，
仅用于观察；意图只传原始 `id`。用 `BlinkRuleDecisionResult` 显式启用 `BlinkIntentDraft`，
同时支持常规动作、墨印和书架操作。默认 `RuleDecisionResult` 的施法仍仅含墨印。
本拍决策在下一拍执行，因此用 `ctx.tick + 1` 判断
是否到达 `readyTick`。以下示例选第一个候选，实际可否施法及落点由权威端复核。

```ts
import type { RuleContext, BlinkRuleDecisionResult, ChantInput, BlinkChantApi } from '@skyscraper/arena-script-sdk';

export function decide(ctx: RuleContext): BlinkRuleDecisionResult {
  const b = ctx.world.blink;
  const point = b?.landings[0];
  if (!b?.known || !point || ctx.tick + 1 < b.readyTick) return { intents: [] };
  return { intents: [
    { type: 'cast', actorId: b.actorId, skillId: 'blink', targetId: point.id, priority: 1 },
  ] };
}

export function chantBlink(input: ChantInput, api: BlinkChantApi): void {
  const point = api.observe();
  if (point.id === input.targetId) api.decorator(api.pipeline(point));
}
```

入口不导出 `chantBlink` 时使用[官方稿](skills/blink.js)。也可以从入口
`export { chantBlink } from './skills/blink'`。观测和管线产物只能在本次调用中
按顺序原样传递。少写 `decorator` 能编译，但配方不匹配；异常或返回 Promise
也不会改用官方稿。训练墨印仍独立使用 `chantInkStrike` 和 `observe → channel → seal`。

## 慢网：显式启用测试服的地面锚点

仅在开放该能力的 PvE 测试场景提供 `world.slowNet`。`SlowNetRuleDecisionResult`
在步法、书架和常规动作之外允许 `SlowNetIntentDraft`，不改变旧稿的默认意图集合。
锚点允许在原位，使用本拍 `anchors` 中的 ID，不传半径、速度或受影响的实体。

```ts
import type { RuleContext, SlowNetRuleDecisionResult, ChantInput, SlowNetChantApi } from '@skyscraper/arena-script-sdk';

export function decide(ctx: RuleContext): SlowNetRuleDecisionResult {
  const net = ctx.world.slowNet;
  const point = net?.anchors[0];
  const focus = ctx.player.ink;
  const next = ctx.tick + 1;
  if (!net?.known || !point || next < net.readyTick ||
      !focus || focus.energy < 2 || next < focus.busyUntil) return { intents: [] };
  return { intents: [
    { type: 'cast', actorId: net.actorId, skillId: 'slow-net', targetId: point.id, priority: 1 },
  ] };
}

export function chantSlowNet(input: ChantInput, api: SlowNetChantApi): void {
  const anchor = api.observe();
  if (anchor.id === input.targetId) api.decorator(api.pipeline(anchor));
}
```

不导出 `chantSlowNet` 时使用[慢网官方稿](skills/slow-net.js)。与步法同为三步，
但不能跨技能复用观测或管线结果。网的范围、持续时间和减速由权威端结算。

## 穿井书箭：选择授权的 PvE 实例

[完整规则](examples/folio-bolt.ts) 用 `FolioBoltRuleDecisionResult` 显式启用书箭。
若为整个模块标注类型，用 `ActionRuleModule<FolioBoltRuleDecisionResult>`。
旧的默认联合、书架、步法、慢网和 `ActionRuleModule` 默认返回值均不加书箭。

仅从 `ctx.world.folioBolt?.targets` 选择 `targetId`，保留完整实例 ID。
`x/y/z` 是观测时的瞄点（毫米，已包含眼高），不是预报的命中点。
可见不代表弹道无阻。宿主只记录本次观测与调用链，释放、飞行、首碰及伤害由权威端决定。
不导出 `chantFolioBolt` 时使用[官方稿](skills/folio-bolt.js)。

## 后续接口

- `ArenaScriptApi` 的实体/建筑/资源/任务查询、路径估算与目标评分工具。
- 任务队列补丁、`memoryPatch` 持久化、角色/队伍 localStorage、建筑 indexedDB。
- 技能、咏唱、能量与事件窗口接口；通用传输、建造计划及任务协作。
- `SourceRef`、结构化决策日志、源码清单及跨 tick 复盘归因。
- TypeScript 发布编译、依赖白名单、V8 worker、CPU/内存配额与输出 schema。

当前包只承诺上述 v0 类型和官方示例。测试覆盖采集运输交付、资源耗尽重选、
低血量携货回撤、守卫/探索、战斗后编目、多人争夺与确定性输出。
