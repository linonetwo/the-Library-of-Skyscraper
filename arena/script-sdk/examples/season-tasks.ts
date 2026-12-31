import type {
  ActionIntentDraft, RuleContext, RuleDecisionResult, TaskDraft,
} from '@skyscraper/arena-script-sdk';

// Keep a destination between decisions. A replacement program can take over
// the same job; the ledger, not the label, decides what was actually delivered.
export function decide(ctx: RuleContext): RuleDecisionResult {
  const { home } = ctx.player as RuleContext['player'] & { home: string };
  const actor = ctx.squad.actors.find(a => a.role === 'gatherer')!;
  const actorId = actor.id;
  const id = 'supply:' + actorId;
  const before = ctx.tasks.items.find(t => t.id === id);
  const base = ctx.world.rooms.find(r => r.id === home)!;
  const distance = (r: {q: number; r: number}) => {
    const x = r.q - base.q, y = r.r - base.r;
    return Math.max(Math.abs(x), Math.abs(y), Math.abs(x + y));
  };
  const stocks = ctx.world.rooms.filter(r => r.resources > 0);
  const source = stocks.find(r => r.id === before?.roomId)
    ?? stocks.sort((a, b) => distance(a) - distance(b))[0];
  const returning = actor.cargo > 0;
  const roomId = returning ? home : source?.id ?? home;
  const blockedReason = actor.hp === 0 ? 'downed' : !returning && !source ? 'noStock' : null;
  const task: TaskDraft = {
    id, actorId, roomId, priority: returning ? 80 : 50, kind: returning ? 'deliver' : 'gather',
    status: blockedReason ? 'blocked' : 'running', blockedReason,
  };
  const intents: ActionIntentDraft[] = [];
  if (!blockedReason) {
    const { priority } = task;
    if (actor.roomId !== roomId) intents.push({ type: 'move', actorId, roomId, priority });
    else if (returning) intents.push({ type: 'deliver', actorId, priority });
    else intents.push({ type: 'gather', actorId, priority });
  }
  if (before?.roomId === roomId && before.kind === task.kind &&
      before.blockedReason === blockedReason && before.status === task.status) return { intents };
  return { intents, taskPatches: [{type: 'upsert', task}] };
}
