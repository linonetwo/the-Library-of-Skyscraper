import type { RuleContext, SlowNetRuleDecisionResult } from '@skyscraper/arena-script-sdk';

// First seat, test resource encounter. Learn the book before loading this rule.
export function decide(ctx: RuleContext): SlowNetRuleDecisionResult {
  const net = ctx.world.slowNet;
  const site = ctx.world.rooms.find(r => r.pve?.trigger === 'resource_pressure');
  if (!net?.known || !site || ctx.memory.cast) return { intents: [] };
  const scouts = ctx.squad.actors.filter(a => a.role === 'scout' || a.id === net.actorId);
  const priority = 50;
  const moving = scouts.filter(a => a.roomId !== site.id);
  if (moving.length) return {
    intents: moving.map(a => ({ actorId: a.id, type: 'move' as const, roomId: site.id, priority })),
  };
  if (site.pve?.spawnAtTick === undefined) {
    const scout = scouts.find(a => a.role === 'scout')!;
    return { intents: [{ type: 'gather', actorId: scout.id, priority }] };
  }
  const anchor = net.anchors.find(a => a.id === 'net:1');
  if (!anchor || net.readyTick > ctx.tick + 1) return { intents: [] };
  return {
    intents: [{ type: 'cast', skillId: 'slow-net', actorId: net.actorId, targetId: anchor.id, priority }],
    memoryPatch: { set: { cast: true } },
  };
}
