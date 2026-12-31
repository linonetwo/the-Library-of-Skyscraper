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
  // 只记本拍可见的余量，不修改房间，也不预判别队的动作。
  const stock = world.rooms.filter(r => r.resources > 0)
    .map(r => ({ ...r, left: r.resources }));
  const intents: ActionIntentDraft[] = [];
  type Worker = typeof squad.actors[number];
  const load = (a: Worker) => Math.min(5, a.cargoCapacity - a.cargo);
  const idle: Worker[] = [];
  // 先分给已到场的队员。能多拿的先选，避免两人都去抢最后一份。
  const workers = squad.actors.filter(a => a.hp > 0);
  for (const actor of workers.sort((a, b) => load(b) - load(a))) {
    const actorId = actor.id;
    const here = stock.find(r => r.id === actor.roomId && r.left > 0);
    if (actor.cargo > 0 && actor.roomId === home) {
      intents.push({ type: "deliver", actorId, priority: 90 });
    } else if (here && load(actor) > 0) {
      here.left -= Math.min(here.left, load(actor));
      intents.push({ type: "gather", actorId, priority: 60 });
    } else if (actor.cargo > 0) {
      intents.push({ type: "move", roomId: home, actorId, priority: 80 });
    } else {
      idle.push(actor);
    }
  }
  // 再分路上的队员：优先指定点，自动选点先看据点距离，再看本人距离。
  for (const actor of idle) {
    const here = world.rooms.find(r => r.id === actor.roomId)!;
    const available = stock.filter(r => r.left > 0);
    const goal = available.find(r => r.id === plan.target) ?? available.sort((a, b) =>
      distance(a, base) - distance(b, base) || distance(a, here) - distance(b, here)
    )[0];
    if (!goal) break;
    goal.left -= Math.min(goal.left, load(actor));
    intents.push({ type: "move", roomId: goal.id, actorId: actor.id, priority: 40 });
  }
  return { intents };
}`;
