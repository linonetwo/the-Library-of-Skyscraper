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
  // The base lattice has a shelf room on each side. Visit the next one
  // when this floor has machinery instead of a bookcase.
  const candidates = ctx.world.rooms.filter(r => r.q === base.q && Math.abs(r.r - base.r) === 1);
  const next = candidates.find(r => r.id !== reader.roomId && r.r > base.r)
    ?? candidates.find(r => r.id !== reader.roomId);
  return next ? move(next.id) : {intents: []};
}
