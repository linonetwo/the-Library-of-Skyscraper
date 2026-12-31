import type { Objective, Phase } from "./objectives";

export const sources = {
  resource_efficiency: ["交付", "实际运回据点的材料"],
  control: ["控制", "材料点等房间的周期收益"],
  catalog: ["书架与核心", "研读书架、核心书库的周期收益，含编目加成"],
  combat: ["战斗", "击倒敌方队员"],
  objective: ["目标", "完成阶段目标的奖励，已计入总分"],
} as const;
type Source = keyof typeof sources;
export type Points = Partial<Record<Source, number>>;
export type ScoreEvent = {
  eventId: string;
  tick: number;
  phase: Phase;
  playerId: string;
  source: Source;
  amount: number;
  reason: string;
  entityId?: string;
  objectiveId?: Objective["objectiveId"];
};
export type Ledger = {
  trackedFromTick: number | null;
  priorScore: number;
  bySource: Points;
  byPhase: Partial<Record<Phase, Points>>;
  events: ScoreEvent[];
  droppedEvents: number;
};

export function reward(o: Objective, ledger?: Ledger) {
  if (o.state !== "completed" || !o.rewardEventId) return;
  return ledger?.events.find(
    (e) =>
      e.eventId === o.rewardEventId &&
      e.source === "objective" &&
      e.reason === "objectiveCompleted" &&
      e.objectiveId === o.objectiveId,
  );
}
