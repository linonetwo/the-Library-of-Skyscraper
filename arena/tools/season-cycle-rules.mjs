import { project as haul } from './season-haul.mjs';

// Two different objectives, sharing the same observation and combat rules.
function expedition(objective) {
  return {
    entry: 'main.ts',
    files: { 'main.ts': `import type { RuleContext, ActionIntentDraft } from '@skyscraper/arena-script-sdk';
export function decide(ctx: RuleContext) {
  const { rooms, actors } = ctx.world;
  const self = ctx.player.id;
  const radius = (q: number, r: number) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
  const intents: ActionIntentDraft[] = [];
  for (const a of ctx.squad.actors) {
    if (!a.hp) continue;
    const here = rooms.find(r => r.id === a.roomId)!;
    const order = { actorId: a.id, priority: 10 };
    const enemy = actors.filter(b => b.owner !== self && b.roomId === a.roomId && b.hp > 0)
      .sort((x, y) => x.hp - y.hp)[0];
    if (enemy && here.kind !== 'base') {
      intents.push({ ...order, type: 'attack', targetId: enemy.id });
      continue;
    }
    const distance = (r: typeof here) => radius(r.q - here.q, r.r - here.r);
    ${objective}
    intents.push(target.id === here.id
      ? { ...order, type: 'claim', roomId: here.id }
      : { ...order, type: 'move', roomId: target.id });
  }
  return { intents };
}` },
  };
}

export const projects = {
  haul,
  // Race the expand preset to the core; occupy the approach before conflict.
  assault: expedition(`const target = [...rooms].sort((a, b) =>
      radius(a.q, a.r) - radius(b.q, b.r) || distance(a) - distance(b))[0];`),
  // Prefer nearby high-yield sites. Once secured, spread out to the next site.
  frontier: expedition(`const value = (r: typeof here) =>
      (String(r.kind) === 'shelf' ? 5 : r.kind === 'resource' ? 3 : 0) - 2 * distance(r);
    const target = rooms.filter(r => r.kind !== 'base' && r.owner !== self &&
      (ctx.tick >= 400 || String(r.kind) !== 'core') && distance(r) <= 2)
      .sort((a, b) => value(b) - value(a))[0] ?? here;`),
};

export const strategies = ['gather', 'assault', 'expand', 'frontier', 'defend', 'haul'];
