// 队伍协作：这里统一提交意图，shared.ts 只读本队视野。
// 改分工从三个角色文件入手：gatherer 采运、guard 攻防、scout 占点与研读。
import type { ActionIntentDraft, RuleContext, RuleDecisionResult } from '@skyscraper/arena-script-sdk';
import { gatherer } from './gatherer.ts';
import { guard } from './guard.ts';
import { scout } from './scout.ts';
import { move, observe, type Order, type Study, type Turn } from './shared.ts';

// 共用的撤退、交战规则优先；然后让各角色提出本拍唯一的行动。
function plan(t: Turn, retreatHp: number, reserved?: string): Order {
  const { actor, here, base } = t;
  if (here === base && actor.role === 'gatherer' && actor.cargo) return gatherer(t);
  if (actor.hp < retreatHp) return move(t, base);
  if (actor.role === 'guard' && here !== base && t.contested(base)) return guard(t);
  const enemy = t.enemies.filter(e => e.roomId === here.id && !(here.kind === 'base' && here.owner === e.owner))
    .sort((a, b) => a.hp - b.hp)[0];
  if (enemy) return { actorId: actor.id, type: 'attack', targetId: enemy.id, priority: 1 };
  if (here === base && actor.hp < actor.maxHp * 0.75) return;
  switch (actor.role) {
    case 'gatherer': return gatherer(t);
    case 'guard': return guard(t);
    case 'scout': return scout(t, reserved);
  }
}

export function decide(ctx: RuleContext): RuleDecisionResult & { study?: Study } {
  const team = observe(ctx);
  const intents: ActionIntentDraft[] = [];
  if (!team) return { intents };

  // 先为交付留出材料点。研读占用侦察自己的行动，单独放在返回值的 study 字段。
  let reserved: string | undefined;
  for (const role of ['gatherer', 'guard', 'scout']) {
    if (intents.length >= ctx.limits.maxIntents) break;
    const actor = ctx.squad.actors.find(a => a.role === role && a.hp > 0);
    if (!actor) continue;
    const here = team.rooms.find(r => r.id === actor.roomId);
    if (!here) continue;
    const order = plan({ ...team, actor, here }, ctx.player.rule.retreatHp, reserved);
    if (!order) continue;
    if ('study' in order) return { intents, study: order.study };
    intents.push(order);
    if (role === 'gatherer') {
      if (order.type === 'gather') reserved = here.id;
      if (order.type === 'move') reserved = order.roomId;
    }
  }
  return { intents };
}
