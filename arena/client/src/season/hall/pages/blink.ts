import type { State } from "../../api";
import type { Point } from "../model";

export const blinkCode = `import type {
  RuleContext, BlinkRuleDecisionResult, ChantInput, BlinkChantApi
} from "@skyscraper/arena-script-sdk";

export function chantBlink(input: ChantInput, api: BlinkChantApi): void {
  const point = api.observe();
  if (point.id === input.targetId) api.decorator(api.pipeline(point));
}

// 只尝试一次。守卫与墨印共用能量，步法有自己的冷却。
export function decide(ctx: RuleContext): BlinkRuleDecisionResult {
  const b = ctx.world.blink, ink = ctx.player.ink;
  if (ctx.memory.blinked || !b?.known || !ink || ink.energy < 1 ||
      ink.releaseTick != null || ctx.tick + 1 < ink.busyUntil ||
      ctx.tick + 1 < b.readyTick || !b.landings.length) return { intents: [] };
  const target = b.landings[b.landings.length - 1];
  return {
    memoryPatch: { set: { blinked: true } },
    intents: [{ type: "cast", skillId: "blink", actorId: b.actorId,
      targetId: target.id, priority: 30 }]
  };
}`;

type Result = {
  actorId: string;
  skillId: string;
  startedTick: number;
  tick: number;
  phase: "released" | "interrupted" | "rejected";
  reason: string | null;
  origin: Point;
  impact: Point | null;
};

export type Personal = {
  blink?: {
    known: boolean;
    actorId: string;
    learnedAtTick: number | null;
    shelfId: string | null;
    readyTick: number;
    landings: readonly Point[];
  };
  ink?: {
    energy: number;
    maxEnergy: number;
    busyUntil: number;
    last: Result | null;
  };
};

const reasons: Record<string, string> = {
  heavyHit: "遭受重击",
  actorDowned: "守卫倒地",
  surfaceBlocked: "起点改变或落脚处失效",
  chantMismatch: "咏唱步骤不符",
  chantError: "咏唱执行出错",
};

function position(p: Point) {
  return `(${p.x / 1000}, ${p.y / 1000}, ${p.z / 1000})`;
}

export function blinkAt(state: State & Personal, shelfId: string) {
  const { blink: b, ink, season, player } = state;
  if (!b?.known || b.shelfId !== shelfId || !ink || b.learnedAtTick == null)
    return;
  const guard = state.actors.find(
    (a) => a.id === b.actorId && a.owner === player.id,
  );
  if (!guard) return;
  const last = ink.last;
  const receipt =
    last?.skillId === "blink" && last.actorId === guard.id
      ? {
          tick: last.tick,
          start: last.startedTick,
          origin: position(last.origin),
          impact: last.phase === "released" && last.impact ? position(last.impact) : null,
          result: { released: "已落地", interrupted: "被打断", rejected: "未生效" }[last.phase],
          reason: last.reason && (reasons[last.reason] ?? last.reason),
        }
      : null;
  return {
    learned: b.learnedAtTick,
    energy: `${ink.energy}/${ink.maxEnergy}`,
    cooldown: Math.max(0, b.readyTick - season.tick),
    readyTick: b.readyTick,
    status: guard.hp <= 0 ? "守卫倒地"
      : season.tick < ink.busyUntil ? "守卫施法中或收势中"
      : !ink.energy ? "等待回能"
      : !b.landings.length ? "暂无落点，先移至平地或桥面"
      : `${b.landings.length} 个候选落点`,
    receipt,
  };
}
