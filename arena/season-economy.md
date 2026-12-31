# 短赛：采运、研读与科技

沿用 [战区接口](season-api.md)。入场后用当前席位的 Bearer token 向
`POST /api/seasons/{id}/plan` 提交 `{"preset":"gather","target":null,"study":"logistics"}`。
侦察员运料到附近书架、占领并研读，采集员继续返仓。`target` 是据点两格内的
书架时优先选择它，否则选据点 `(q,r+1)`。满三级后侦察员回到预制行为。
换岗、改分支或换书架先把上趟货物送回据点，原研读任务中途重载则继续送往书架。
省略 `study` 或设为 `null` 停止预制研读；如原接口，提交计划会停用 TS。

`GET /api/seasons/{id}/state` 的 `economy` 与 `ctx.world.economy` 相同，只含本队。
`materials` 是原 `player.materials`，返仓和建修沿用原账；`catalogScore` 是
`report.controlScore`，已计入排名总分 `player.score`，不要相加。其余三项上限各 60：

- `supplies` 补给：每实际返仓 5 份材料获得 1，零头累计。不会从初始库存或旧档累计量补发。
- `compute` 算力：每 10 拍据点和有耐久的己方塔各产 1。
- `memeFlow` 模因流量：每 10 拍已控制的研读书架产 1、核心书库产 3。
  新场次 `season.control = guarded`：据点以外，驻有己方存活成员或建有尚存耐久的
  己方塔才产生控点分和流量。敌方存活角色进驻即暂停该点全部产出，清场后恢复。
  每 10 拍材料点 5、研读书架 10、核心书库 50，走廊和据点只用于通行或建设。
  暂停产出保留归属。`ownership` 旧场次沿开局规则，仍按归属累计原控点分。

`tech` 是五个分支各自的等级（0—3），`costs[tech]` 是下一档的费用，满级为 `null`。
升到第 n 级花研读者**随身** `cargo:5`，另花己方 `supplies:1, compute:n, memeFlow:n`。
返仓和送书架是两条不同的运输任务。同一批材料不能既返仓又在书架消费。
结算时角色须存活并站在本队控制、没有敌人同处的书架或核心书库；战斗先于研读，
倒地丢货不再行动。采运与研读沿用每拍轮转次序；周期收入在行动后结算。

| `tech` | 每级效果 |
|---|---|
| `logistics` 物流 | 三人各加 5 携带容量 |
| `construction` 建设 | 修塔多恢复 10 耐久，仍花 2 建材 |
| `catalog` 编目 | 每个正常产出的书架、核心书库每 10 拍多得 2 分 |
| `combat` 战斗 | 角色命中伤害加 2，不加塔伤害 |
| `chant` 咏唱 | 前线补给恢复时，若仍有伤势且有算力，额外花 1 算力，多恢复 5 生命/级 |

据点原有恢复不变。每 10 拍在己方控制的据点外房间，伤员按角色 ID 顺序各花
1 补给恢复最多 5 生命，补给不足则不恢复。咏唱在此只影响恢复，不新增施法协议。
科技随队伍保存，换脚本不清空，新赛季从零开始；它不是 #291 训练局的限时书页。

`lastStudy` 初始为 `null`，只记录本队最近一次进入结算的研读。成功示例：

```json
{"tick":10,"actorId":"p1-scout","roomId":"pcg:4:1","tech":"logistics","level":1,"blockedReason":null,"spent":{"cargo":5,"supplies":1,"compute":1,"memeFlow":1}}
```

失败不扣费，`spent` 全零，`level` 不变。`blockedReason` 为 `notAtShelf`、
`notControlled`、`contested`、`maxLevel`、`cargo`、`supplies`、`compute` 或 `memeFlow`。
倒地或脚本解码失败没有研读回执，以 `tick` 判断是否为新记录。

## TS 选择研读

按 [脚本接口](season-script.md) 将下例作为 `main.ts` 发布。每拍可在 `intents` 旁
给一个 `study:{actorId,roomId,tech}`。它占一个意图名额，同一角色不能再提交普通意图。
冒用他人、目标不是可见书架/核心、额外自报费用、超额或重复派遣，整次决策连同
记忆补丁一起拒绝。资源与实地条件由服务端另行判定。没有新增路由，也不修改
训练 SDK 的动作或任务标签。示例用出生点旁的资源点和书架，改 `branch` 即可换路线。

```ts
import type { RuleContext, RuleDecisionResult, ActionIntentDraft } from '@skyscraper/arena-script-sdk';

type Tech = 'logistics' | 'construction' | 'catalog' | 'combat' | 'chant';
type Cost = { cargo: number; supplies: number; compute: number; memeFlow: number };
type Economy = Omit<Cost, 'cargo'> & { costs: Record<Tech, Cost | null> };
type Decision = RuleDecisionResult & { study?: { actorId: string; roomId: string; tech: Tech } };
const branch: Tech = 'logistics';

export function decide(ctx: RuleContext): Decision {
  const { economy } = ctx.world as RuleContext['world'] & { economy?: Economy };
  const { home } = ctx.player as RuleContext['player'] & { home: string };
  const base = ctx.world.rooms.find(r => r.id === home);
  const intents: ActionIntentDraft[] = [];
  if (!base || !economy) return { intents };
  const mine = ctx.world.rooms.find(r => r.q === base.q + 1 && r.r === base.r)!;
  const shelf = ctx.world.rooms.find(r => r.q === base.q && r.r === base.r + 1)!;
  const cost = economy.costs[branch];
  let study: Decision['study'];
  for (const actor of ctx.squad.actors) {
    if (!actor.hp || actor.role === 'guard') continue;
    const who = { actorId: actor.id, priority: 50 };
    const reader = actor.role === 'scout';
    if (reader && !cost) continue;
    if (actor.cargo < (reader ? cost!.cargo : 5)) {
      if (actor.roomId !== mine.id) intents.push({ ...who, type: 'move', roomId: mine.id });
      else if (mine.resources > 0) intents.push({ ...who, type: 'gather' });
    } else if (!reader) {
      if (actor.roomId !== home) intents.push({ ...who, type: 'move', roomId: home });
      else intents.push({ ...who, type: 'deliver' });
    } else if (actor.roomId !== shelf.id) {
      intents.push({ ...who, type: 'move', roomId: shelf.id });
    } else if (shelf.owner !== ctx.player.id) {
      intents.push({ ...who, type: 'claim', roomId: shelf.id });
    } else if (cost && economy.supplies >= cost.supplies &&
               economy.compute >= cost.compute && economy.memeFlow >= cost.memeFlow) {
      study = { actorId: actor.id, roomId: shelf.id, tech: branch };
    }
  }
  return study ? { intents, study } : { intents };
}
```
