import { presets, type Plan, type Season, type State } from "../api";
import type { Ledger } from "./ledger";

type Rule =
  Pick<Plan, "preset"> | { sourceHash: string; publishedAtTick: number };
type Totals = {
  materials: number;
  score: number;
  rule: Rule;
  report: NonNullable<State["report"]>;
};
type Split = Totals & { phase: Season["phase"]; throughTick: number };
export type ScriptHealth = {
  firstTick: number | null;
  decisions: number;
  failures: number;
  incidents: {
    sourceHash: string;
    publishedAtTick: number;
    firstTick: number;
    lastTick: number;
    failures: number;
    message: string;
    recoveredAtTick: number | null;
  }[];
};
export type Report = Totals & {
  season: Season;
  playerId: string;
  rank: number;
  breakdown: {
    deliveries: number;
    control: number;
    combat: number;
    objective?: number;
  };
  objectives?: State["objectives"];
  scoreLedger?: Ledger;
  scriptHealth?: ScriptHealth;
  closedPhases: Split[];
};
export function ruleName(rule: Rule) {
  return "preset" in rule
    ? `预制 · ${presets[rule.preset]}`
    : `脚本 ${rule.sourceHash.slice(0, 10)} · 第 ${rule.publishedAtTick} 刻发布`;
}

const order = ["opening", "expansion", "conflict"];
export function phaseScores(card: Report) {
  const rows = [...card.closedPhases];
  const { phase, tick } = card.season;
  if (phase !== "settled") rows.push({ ...card, phase, throughTick: tick });
  return rows.map((row, i) => {
    // A late join or a legacy checkpoint can leave the starting boundary unknown.
    const previous = rows[i - 1];
    const contiguous =
      previous &&
      order.indexOf(previous.phase) + 1 === order.indexOf(row.phase);
    const base = contiguous ? previous : undefined;
    const { report } = row;
    const points =
      row.phase !== "settled" && card.scoreLedger?.byPhase[row.phase];
    return {
      ...row,
      points,
      cumulative: !base && row.phase !== "opening",
      score: row.score - (base?.score ?? 0),
      report: {
        delivered: report.delivered - (base?.report.delivered ?? 0),
        captures: report.captures - (base?.report.captures ?? 0),
        defeats: report.defeats - (base?.report.defeats ?? 0),
        controlScore: report.controlScore - (base?.report.controlScore ?? 0),
      },
    };
  });
}
