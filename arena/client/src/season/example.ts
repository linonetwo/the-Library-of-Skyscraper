export const example = `import type { ActionIntentDraft, RuleContext, RuleDecisionResult } from "@skyscraper/arena-script-sdk";

type SeasonPlayer = RuleContext["player"] & {
  home: string;
  plan: { target: string | null };
};

type Hex = { q: number; r: number };
function distance(a: Hex, b: Hex) {
  const q = a.q - b.q, r = a.r - b.r;
  return Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
}

export function decide(ctx: RuleContext): RuleDecisionResult {
  const { squad, world } = ctx;
  const { home, plan } = ctx.player as SeasonPlayer;
  const base = world.rooms.find(r => r.id === home)!;
  const stock = world.rooms.filter(r => r.resources > 0);
  const marked = stock.find(r => r.id === plan.target);
  const intents: ActionIntentDraft[] = [];
  for (const actor of squad.actors) {
    if (!actor.hp) continue;
    const actorId = actor.id;
    const here = world.rooms.find(r => r.id === actor.roomId)!;
    if (actor.cargo > 0 && actor.roomId === home) {
      intents.push({ type: "deliver", actorId, priority: 90 });
    } else if (actor.cargo >= actor.cargoCapacity || (actor.cargo > 0 && !here.resources)) {
      intents.push({ type: "move", roomId: home, actorId, priority: 80 });
    } else if (here.resources > 0) {
      intents.push({ type: "gather", actorId, priority: 60 });
    } else {
      // 不追逐视野边界：自动选点先看据点距离，再看本人距离。
      const goal = marked ?? [...stock].sort((a, b) =>
        distance(a, base) - distance(b, base) ||
        distance(a, here) - distance(b, here)
      )[0];
      if (goal) intents.push({ type: "move", roomId: goal.id, actorId, priority: 40 });
    }
  }
  return { intents };
}`;
