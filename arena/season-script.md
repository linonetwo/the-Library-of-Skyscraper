# 通天书苑 · 持续战区脚本

把下面的代码保存为 `main.ts`。按 [赛季 API](season-api.md) 向
`POST /api/seasons/{id}/scripts` 提交 `{files: {"main.ts": 源码字符串}, entry: "main.ts"}`，
使用入场时的 Bearer token。发布成功后下一拍开始执行。查看 `State.script.lastError`
可排查运行错误；提交 `/plan` 切回预制策略。

示例：优先去计划指定的可见资源房，否则选离据点最近的资源房。满载或资源耗尽就返程，
到家交付。`ticks` 记录脚本成功提交的次数，`goal` 记录观察到的本队当期目标。

```ts
import type {
  ActionIntentDraft, RuleContext, RuleDecisionResult,
} from '@skyscraper/arena-script-sdk';

type SeasonPlayer = RuleContext['player'] & {
  readonly home: string;
  readonly plan: {
    readonly preset: 'gather' | 'expand' | 'defend';
    readonly target: string | null;
  };
};

export function decide(ctx: RuleContext): RuleDecisionResult {
  const { home, plan } = ctx.player as SeasonPlayer;
  const base = ctx.world.rooms.find(room => room.id === home)!;
  function distance(room: { q: number; r: number }) {
    const q = room.q - base.q, r = room.r - base.r;
    return Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
  }
  const stocks = ctx.world.rooms.filter(room => room.resources > 0);
  const target = stocks.find(room => room.id === plan.target)
    ?? stocks.sort((a, b) => distance(a) - distance(b))[0];

  const intents: ActionIntentDraft[] = [];
  for (const actor of ctx.squad.actors) {
    if (actor.hp === 0) continue;
    const actorId = actor.id;
    const here = stocks.find(room => room.id === actor.roomId);
    if (actor.cargo > 0 && actor.roomId === home) {
      intents.push({ type: 'deliver', actorId, priority: 90 });
    } else if (actor.cargo >= actor.cargoCapacity || (actor.cargo > 0 && !here)) {
      intents.push({ type: 'move', actorId, roomId: home, priority: 80 });
    } else if (here) {
      intents.push({ type: 'gather', actorId, priority: 60 });
    } else if (target) {
      intents.push({ type: 'move', actorId, roomId: target.id, priority: 40 });
    }
  }
  const n = ctx.memory.ticks;
  const goal = ctx.player.objective?.objectiveId ?? null;
  return { intents, memoryPatch: { set: { ticks: typeof n === 'number' ? n + 1 : 1, goal } } };
}
```

`decide` 是同步函数。V8 不提供文件、网络或 Node.js API；不要依赖全局变量跨拍保存数据。
`ctx.squad.actors` 只含己方；`ctx.world.rooms/actors` 与己方 State 使用相同视野。
`player.home` 是房间 ID，`player.plan` 保留原计划。旧 SDK 的 `player.rule.preset`
把 `expand` 表示为 `explore`。房间的实际 `kind` 是赛季类型
`base | resource | shelf | hall | core`，另有数值 `tower`；判断资源直接用 `resources`。

每拍最多 `ctx.limits.maxIntents` 条（当前为 6），每人执行 `priority` 最高的一条。
`move` 指定可见 `roomId`，每拍走一格；`gather`、`deliver` 无额外参数；
`attack` 指定可见敌人的 `targetId`，同房间才能命中。`claim`、`build` 指定当前
`roomId`，建塔需 `kind: 'tower'`；`repair` 的 `buildingId` 是塔所在房间 ID。

### 持续任务计划

[采集员往返交付](script-sdk/examples/season-tasks.ts) 可直接作 `main.ts`。任务由程序维护：
`ctx.tasks.items` 保留上次选中的资源房，`taskPatches` 用 `{type:'upsert', task}`
修改一条或 `{type:'remove',taskId}` 移除一条。目标取当前视野内的房间和本队执行者。
每拍最多 32 次更新，合并后最多 128 项、65,536 字节。任务、意图和记忆在同一拍提交。

本人 `state.tasks.items` 按 ID 排列，`sourceHash`、`updatedAtTick` 记录最近写入者和决策拍。
换稿、改用预制、服务器重启均保留队列。`preview.active.tasks`、`preview.draft.tasks`
显示各自试跑后的计划。时间线 `taskChanges` 只在有变动的拍记录 `upserted`、`removed`
和本次写入的 `blocked` 数量。`status` 和 `blockedReason` 是策略自报；只有 `intents`
驱动实际行动。对照角色轨迹、交付账本和分数判断执行效果。

### 书页：搬运、试验、生产

[完整 TS 规则](script-sdk/examples/season-pages.ts) 用五份随身材料换一次试验和两次调用。
`ctx.world.pages` 与本人 `state.pages` 同源。`shelves` 只列队员到场、二层西平台
有 `Archive` 的研读室或核心。`shelfId` 即房间地址。到场后连续提交 `scanShelf`
意图会先走西梯，到平台才扫描；`identifyShelf` 花三份随身材料揭示 `candidate.recipe`。
二者都在 `intents` 内，类型为 `RuleDecisionResult<ActionIntentDraft | ShelfIntentDraft>`。

把 `invokePage: { actorId, shelfId, key: candidate.key }` 放在 `intents` 同级，占该队员
这一拍的行动。`water-1` 是沿用训练数据的生产试配方，调用花随身材料一份和算力一份，
按当前效力补给 +2 或 +1，供前线恢复用。材料、算力或仓容不足时整次调用原样退回。
行动前的战斗可使携带者倒地、失去物资。实验与调用都不计入交付积分。

时钟从本场第零拍起算，每 120 拍一版，前 60 拍产出较多，到 `expiresAtTick`
换页；同场同室同版共享原文和时钟，鉴定进度跟队。复制、换稿和重启不会刷新效力。
`pages.receipts` 保留最近一次操作拍的实际收支；在个人时间线 `pageReceipts` 可复盘
当拍原文、消耗、产出和失败原因。`submittedKey` 保留提交时的精确文本，`key` 和
`recipe` 则是该拍本队已知内容。到期后仍能复盘实验，但需重新扫描才可继续生产。
以上数值用于 v0.8 平衡实验。

`memoryPatch` 可省略。先按 `remove: ['key']` 删除，再用 `set: {key: value}`
覆盖顶层键；合并后的 JSON 最多 65,536 字节。再次发布相同源码哈希保留记忆，换版本或
切回预制策略会清空。执行超时、越权或补丁无效时，本队该拍不执行动作，也不写入记忆。
