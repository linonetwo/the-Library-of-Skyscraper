import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "../node_modules/esbuild/lib/main.js";

const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("../src/season/reports/score.ts", import.meta.url))],
  bundle: true, write: false, format: "esm",
});
const { phaseScores } = await import(`data:text/javascript,${encodeURIComponent(outputFiles[0].text)}`);

const opening = {
  phase: "opening", throughTick: 200, score: 225, materials: 90,
  report: { delivered: 125, captures: 1, defeats: 0, controlScore: 100 },
};
const expansion = {
  phase: "expansion", throughTick: 400, score: 392, materials: 194,
  report: { delivered: 192, captures: 1, defeats: 0, controlScore: 200 },
};
const conflict = {
  phase: "conflict", throughTick: 600, score: 558, materials: 260,
  report: { delivered: 268, captures: 1, defeats: 0, controlScore: 290 },
};

test("settled report counts each closed phase once and keeps endpoint materials", () => {
  const rows = phaseScores({
    season: { phase: "settled", tick: 600 }, closedPhases: [opening, expansion, conflict],
  });
  assert.deepEqual(rows.map(r => r.score), [225, 167, 166]);
  assert.deepEqual(rows[1].report, { delivered: 67, captures: 0, defeats: 0, controlScore: 100 });
  assert.equal(rows[1].materials, 194);
});

test("late join and missing snapshots never attribute earlier points to one phase", () => {
  const live = { ...conflict, season: { phase: "conflict", tick: 590 } };
  const rows = phaseScores({ ...live, closedPhases: [expansion] });
  assert.deepEqual(rows.map(r => [r.cumulative, r.score]), [[true, 392], [false, 166]]);
  assert.equal(rows[1].throughTick, 590);
  const gap = phaseScores({ ...live, closedPhases: [opening] });
  assert.equal(gap[1].cumulative, true);
  assert.equal(gap[1].score, 558);
  assert.deepEqual(phaseScores({ season: { phase: "settled" }, closedPhases: [] }), []);
});

test("ledger phase points are already split and objective rewards are not added twice", () => {
  const expansionPoints = { resource_efficiency: 67, control: 55, catalog: 28, objective: 17 };
  const card = {
    season: { phase: "settled", tick: 600 },
    closedPhases: [opening, {...expansion, report: {...expansion.report, controlScore: 183}}],
    scoreLedger: { priorScore: 12, byPhase: { opening: { resource_efficiency: 113, control: 100 }, expansion: expansionPoints } },
  };
  const rows = phaseScores(card);
  assert.equal(rows[1].score, 167);
  assert.deepEqual(rows[1].points, expansionPoints);
  assert.equal(rows[1].report.controlScore, 83);
});
