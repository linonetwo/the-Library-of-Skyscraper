export const example = `import type { RuleContext, RuleDecisionResult } from "@skyscraper/arena-script-sdk";

type SeasonPlayer = RuleContext["player"] & {
  home: string;
  plan: { target: string | null };
};

// 优先采集指定的材料点，满载后送回据点。
export function decide(ctx: RuleContext): RuleDecisionResult {
  const { squad, world } = ctx;
  const player = ctx.player as SeasonPlayer;
  const stock = world.rooms.filter(r => r.resources > 0);
  const goal = stock.find(r => r.id === player.plan.target) ?? stock[0];
  return {
    intents: squad.actors.filter(a => a.hp > 0).map(a => {
      const base = { actorId: a.id, priority: 10 };
      const returning = a.cargo >= a.cargoCapacity || !goal
        || (a.cargo > 0 && !stock.some(r => r.id === a.roomId));
      const roomId = returning ? player.home : goal.id;
      if (a.roomId !== roomId) return { ...base, type: "move", roomId };
      return { ...base, type: returning ? "deliver" : "gather" };
    })
  };
}`;
