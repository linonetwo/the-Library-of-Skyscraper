import type { ActionIntentDraft, RuleContext, RuleDecisionResult } from '@skyscraper/arena-script-sdk';

// Test season, first seat: bring the load home at the warning. Leave the
// guard in the room to fight. Never infer an enemy ID from the spawn tick.
export function decide(ctx: RuleContext): RuleDecisionResult {
  const intents: ActionIntentDraft[] = [];
  const site = ctx.world.rooms.find(r => r.pve?.trigger === 'resource_pressure');
  const home = (ctx.player as typeof ctx.player & { home: string }).home;
  if (!site) return { intents };
  const warning = site.pve?.spawnAtTick !== undefined;
  const enemy = ctx.world.enemies?.find(e => e.pve && e.roomId === site.id);
  for (const a of ctx.squad.actors) {
    if (!a.hp) continue;
    const who = { actorId: a.id, priority: 50 };
    const guard = a.role === 'guard';
    if (a.hp < 35 || (!guard && (warning || enemy || a.cargo >= a.cargoCapacity || (a.cargo && a.roomId === home)))) {
      if (a.roomId !== home) intents.push({ ...who, type: 'move', roomId: home });
      else if (a.cargo) intents.push({ ...who, type: 'deliver' });
    } else if (a.roomId !== site.id) {
      intents.push({ ...who, type: 'move', roomId: site.id });
    } else if (guard && enemy) {
      intents.push({ ...who, type: 'attack', targetId: enemy.id });
    } else if (!guard && site.resources) {
      intents.push({ ...who, type: 'gather' });
    }
  }
  return { intents };
}
