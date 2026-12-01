const main = `import type { RuleContext } from '@skyscraper/arena-script-sdk';
import { decideCourier } from './courier';
export function decide(ctx: RuleContext) {
  const courier = ctx.squad.actors.find(actor => actor.id === 'p1-gatherer');
  return { intents: courier && !courier.travel ? decideCourier(courier, ctx.tick) : [] };
}`;
const header = `import type { RuleDecisionResult, RuleContext } from '@skyscraper/arena-script-sdk';
type Courier = RuleContext['squad']['actors'][number];
export function decideCourier(courier: Courier, tick: number): RuleDecisionResult["intents"] {
  const base = {actorId: courier.id, priority: 10};`;
const project = (courier) => ({ entry: 'main.ts', files: { 'main.ts': main, 'courier.ts': header + courier } });

export const examples = {
  starter: project(`
  // Demonstrates that a deliver intent with no cargo earns zero.
  return [{ ...base, type: 'deliver' }];
}`),
  reference: project(`
  // One partial load, then hold safely at home for the rest of the exercise.
  if (courier.roomId === 'room-0') {
    if (courier.cargo > 0) return [{ ...base, type: 'deliver' }];
    if (tick > 0) return [];
    return [{ ...base, type: 'move', roomId: 'room-1' }];
  }
  return courier.cargo > 0 ? [{ ...base, type: 'move', roomId: 'room-0' }] : [{ ...base, type: 'gather' }];
}`),
};
