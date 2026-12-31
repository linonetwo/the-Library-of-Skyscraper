// Same number of worker jobs but different traffic on the two authorities.
const mixes = {
  1: ['haul', 'gather', 'defend', 'expand', 'haul', 'gather', 'defend', 'gather',
      'frontier', 'expand', 'gather', 'defend', 'haul', 'gather', 'expand', 'gather'],
  2: ['frontier', 'expand', 'gather', 'defend', 'frontier', 'expand', 'defend', 'expand',
      'haul', 'gather', 'expand', 'defend', 'frontier', 'expand', 'gather', 'expand'],
};

export function strategy(shard, index) {
  const mix = mixes[shard];
  return mix[index % mix.length];
}

function project(decision) {
  return {
    entry: 'main.ts',
    files: { 'main.ts': `import type { RuleContext, ActionIntentDraft } from '@skyscraper/arena-script-sdk';
export function decide(ctx: RuleContext) {
  const { rooms, actors } = ctx.world;
  const { home, id } = ctx.player as typeof ctx.player & { home: string };
  const intents: ActionIntentDraft[] = [];
  for (const a of ctx.squad.actors) {
    if (!a.hp) continue;
    const order = { actorId: a.id, priority: 10 };
    const here = rooms.find(r => r.id === a.roomId)!;
    const distance = (r: typeof here) => {
      const q = r.q - here.q, s = r.r - here.r;
      return Math.max(Math.abs(q), Math.abs(s), Math.abs(q + s));
    };
    ${decision}
  }
  return { intents };
}` },
  };
}

export const projects = {
  haul: project(`if (a.cargo) {
      intents.push(here.id === home ? { ...order, type: 'deliver' }
        : { ...order, type: 'move', roomId: home });
    } else {
      const source = rooms.filter(r => r.resources > 0).sort((a,b) => distance(a) - distance(b))[0];
      if (source) intents.push(here.id === source.id ? { ...order, type: 'gather' }
        : { ...order, type: 'move', roomId: source.id });
    }`),
  frontier: project(`const enemy = actors.find(b => b.owner !== id && b.roomId === here.id && b.hp > 0);
    if (enemy && here.kind !== 'base') {
      intents.push({ ...order, type: 'attack', targetId: enemy.id });
      continue;
    }
    const value = (r: typeof here) => (String(r.kind) === 'shelf' ? 5 : r.kind === 'resource' ? 3 : 0)
      - 2 * distance(r);
    const target = rooms.filter(r => r.kind !== 'base' && r.owner !== id && distance(r) <= 2 &&
      (ctx.tick >= 400 || String(r.kind) !== 'core')).sort((a,b) => value(b) - value(a))[0] ?? here;
    intents.push(here.id === target.id ? { ...order, type: 'claim', roomId: here.id }
      : { ...order, type: 'move', roomId: target.id });`),
};
