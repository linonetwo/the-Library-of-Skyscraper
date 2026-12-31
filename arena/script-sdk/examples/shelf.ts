import type { RuleContext, ShelfRuleDecisionResult } from '@skyscraper/arena-script-sdk';

/** Publish as main.ts in a fresh first-expedition training session. */
export function decide(ctx: RuleContext): ShelfRuleDecisionResult {
  const shelf = ctx.world.shelf;
  if (!shelf) return { intents: [] };
  if (shelf.receipt && shelf.candidate) {
    // Keep an exact copy, but read its age from the authority, never the copy.
    const 原文 = shelf.candidate.key;
    return {
      intents: [],
      memoryPatch: { set: { 原文, remainingTicks: shelf.remainingTicks } },
    };
  }
  const actor = ctx.squad.actors.find(a => a.role === 'gatherer');
  if (!actor || actor.travel || !actor.hp) return { intents: [] };
  const base = { actorId: actor.id, priority: 60 };
  if (actor.roomId !== shelf.roomId) {
    return { intents: [{ ...base, type: 'move', roomId: shelf.roomId }] };
  }
  if (!shelf.candidate) {
    return { intents: [{ ...base, type: 'scanShelf', shelfId: shelf.shelfId }] };
  }
  if (actor.cargo < shelf.experimentCost) {
    const interval = (ctx.world.scenarioConfig as { gatherIntervalTicks?: number } | undefined)?.gatherIntervalTicks;
    if (interval && actor.actionTick !== undefined && ctx.tick < actor.actionTick + interval) {
      return { intents: [] };
    }
    return { intents: [{ ...base, type: 'gather' }] };
  }
  return { intents: [{ ...base, type: 'identifyShelf', shelfId: shelf.shelfId }] };
}
