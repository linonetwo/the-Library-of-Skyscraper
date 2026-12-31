import { check } from './season-http.mjs';

// Standalone season example. Only the authority compiles and runs this project.
export const project = {
  entry: 'main.ts',
  files: {
    'main.ts': `import type { RuleContext, ActionIntentDraft } from '@skyscraper/arena-script-sdk';

export function decide(ctx: RuleContext) {
  const { home } = ctx.player as typeof ctx.player & { home: string };
  const rooms = ctx.world.rooms;
  const base = rooms.find(r => r.id === home)!;
  const sources = rooms.filter(r => r.resources > 0);
  const distance = (r: typeof base) => {
    const q = r.q - base.q, s = r.r - base.r;
    return Math.max(Math.abs(q), Math.abs(s), Math.abs(q + s));
  };
  sources.sort((a, b) => distance(a) - distance(b));
  const intents: ActionIntentDraft[] = [];
  for (const actor of ctx.squad.actors) {
    if (actor.hp <= 0) continue;
    const order = { actorId: actor.id, priority: 10 };
    if (actor.cargo > 0) {
      intents.push(actor.roomId === home
        ? { ...order, type: 'deliver' }
        : { ...order, type: 'move', roomId: home });
    } else if (sources.some(r => r.id === actor.roomId)) {
      intents.push({ ...order, type: 'gather' });
    } else if (sources.length) {
      intents.push({ ...order, type: 'move', roomId: sources[0].id });
    }
  }
  return { intents };
}`,
  },
};

// Compare only the published player's actors, never visible opponents or preset ticks.
export function observe(p, { actors, player, season, report }, restoring) {
  const own = actors.filter(a => a.owner === player.id);
  const previous = p.observation;
  if (restoring) {
    // This rule never spends. Catch-up deliveries may change the balance, but
    // the first restored frame is a baseline, not evidence of live execution.
    const delta = player.materials - previous.materials;
    const accounted = previous.delivered === undefined || report?.delivered - previous.delivered === delta;
    check(accounted && delta >= 0 && (season.tick > previous.tick || delta === 0), 'materialsRestore');
    p.effects = new Set();
  } else if (previous && season.tick > previous.tick) {
    for (const actor of own) {
      const before = previous.actors.get(actor.id);
      if (!before || !actor.hp || !before.hp) continue;
      if (actor.roomId !== before.roomId) p.effects.add('moved');
      if (actor.cargo > before.cargo) p.effects.add('loaded');
    }
    if (player.materials > previous.materials) p.effects.add('materialsGained');
  }
  p.observation = {
    tick: season.tick, actors: new Map(own.map(a => [a.id, a])), materials: player.materials,
    delivered: report?.delivered,
  };
}

export function effectCounts(scripted) {
  const count = key => scripted.filter(p => p.effects.has(key)).length;
  return {
    moved: count('moved'), loaded: count('loaded'), materialsGained: count('materialsGained'),
    active: scripted.filter(p => p.effects.size > 0).length,
  };
}
