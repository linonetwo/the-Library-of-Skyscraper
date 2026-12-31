import type { Season } from "../api";

export type Phase = Exclude<Season["phase"], "settled">;
export type Objective = {
  objectiveId: "delivery" | "shelf" | "core";
  phase: Phase;
  state: "available" | "active" | "completed" | "expired";
  metric: "deliveries" | "shelfScore" | "coreScore";
  progress: number;
  progressRequired: number;
  scoreValue: number;
  startsAtTick: number;
  expiresAtTick: number;
  completedAtTick: number | null;
  rewardEventId: string | null;
};

const metrics = {
  deliveries: ["运回据点", "成功交付", "次"],
  shelfScore: ["书架得分", "研读书架得分", "分"],
  coreScore: ["核心得分", "核心书库得分", "分"],
} as const;

export function currentObjective(
  items: Objective[] | undefined,
  season: Season,
) {
  return items?.find(
    (o) =>
      o.phase === season.phase &&
      o.startsAtTick <= season.tick &&
      season.tick < o.expiresAtTick,
  );
}

export function progress(o: Objective, tick: number) {
  const [name, label, unit] = metrics[o.metric];
  const amount = Math.min(o.progress, o.progressRequired);
  const count = `${amount}/${o.progressRequired}`;
  const remaining = Math.max(0, o.expiresAtTick - tick);
  return {
    name,
    count,
    amount,
    remaining,
    detail: `${label} ${count} ${unit}`,
  };
}
