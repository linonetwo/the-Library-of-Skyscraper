import type { ActionIntentDraft, RuleContext, RuleDecisionResult, ShelfIntentDraft } from '@skyscraper/arena-script-sdk';

// A five-unit load covers an experiment and two production runs. Pass the
// original text through verbatim: neither a translated label nor an alias.
export function decide(ctx: RuleContext): RuleDecisionResult<ActionIntentDraft | ShelfIntentDraft> {
  const reader = ctx.squad.actors.find(a => a.role === 'gatherer')!;
  const actorId = reader.id, priority = 60;
  const home = (ctx.player as { readonly home?: string }).home;
  const base = ctx.world.rooms.find(r => r.id === home)!;
  const shelves = ctx.world.pages!.shelves;
  const current = shelves.find(s => s.roomId === reader.roomId);
  const page = current?.candidate;
  const move = (roomId: string): RuleDecisionResult => ({
    intents: [{type: 'move', actorId, roomId, priority}],
  });
  if (reader.hp === 0) return {intents: []};
  if (current && reader.cargo > 0) {
    const { shelfId, experimentCost } = current;
    if (!page) return {intents: [{type: 'scanShelf', actorId, shelfId, priority}]};
    if (page.recipe) {
      return {intents: [], invokePage: {actorId, shelfId, key: page.key}};
    }
    if (reader.cargo >= experimentCost + 1) {
      return {intents: [{type: 'identifyShelf', actorId, shelfId, priority}]};
    }
  }
  if (reader.cargo < 5) {
    const stock = ctx.world.rooms.find(r => r.q === base.q - 1 && r.r === base.r && r.resources)
      ?? ctx.world.rooms.find(r => r.resources > 0);
    if (!stock) return {intents: []};
    if (reader.roomId !== stock.id) return move(stock.id);
    return {intents: [{type: 'gather', actorId, priority}]};
  }
  // Legacy halls can have machinery on both landings. Remember exhausted
  // destinations even while crossing the base to the opposite side.
  const nearby = ctx.world.rooms.filter(r => r.q === base.q && Math.abs(r.r - base.r) === 1 &&
    ['shelf','core'].includes(r.kind));
  const empty = nearby.find(r => r.id === reader.roomId);
  const next = nearby.filter(r => r.id !== empty?.id && !ctx.memory['empty:' + r.id])
    .sort((a, b) => b.r - a.r)[0];
  const result = next ? move(next.id) : reader.roomId !== home ? move(base.id)
    : {intents: [{type:'deliver' as const, actorId, priority}]};
  return empty ? {...result, memoryPatch: {set: {['empty:' + empty.id]: true}}} : result;
}
