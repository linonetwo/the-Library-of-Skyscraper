import assert from "node:assert/strict";
import test from "node:test";
import {
  currentObjective,
  progress,
} from "../src/season/reports/objectives.ts";
import { reward } from "../src/season/reports/ledger.ts";

const goal = {
  phase: "expansion",
  objectiveId: "shelf",
  metric: "shelfScore",
  state: "active",
  startsAtTick: 203,
  expiresAtTick: 411,
  progress: 10,
  progressRequired: 14,
  scoreValue: 17,
  completedAtTick: null,
  rewardEventId: null,
};

test("HUD uses the authoritative half-open phase interval, including completed goals", () => {
  const at = (tick) => ({ phase: goal.phase, tick });
  assert.equal(currentObjective(undefined, at(203)), undefined);
  assert.equal(currentObjective([], at(203)), undefined);
  assert.equal(currentObjective([goal], at(202)), undefined);
  assert.equal(currentObjective([goal], at(203)), goal);
  assert.equal(currentObjective([goal], at(411)), undefined);
  const done = { ...goal, state: "completed", progress: 16 };
  assert.equal(currentObjective([done], at(410)), done);
  assert.equal(progress(done, 410).remaining, 1);
  assert.equal(progress(done, 411).remaining, 0);
  assert.equal(progress(done, 410).count, "14/14");
});

test("progress alone is not proof, and unrelated awards must not substitute for an evicted event", () => {
  const event = {
    eventId: "e-8",
    objectiveId: "shelf",
    source: "objective",
    reason: "objectiveCompleted",
    amount: 17,
  };
  const ledger = { events: [event] };
  const complete = {
    ...goal,
    state: "completed",
    completedAtTick: 305,
    rewardEventId: "e-8",
  };
  assert.equal(reward({ ...goal, progress: 14 }, ledger), undefined);
  assert.equal(reward(complete, ledger), event);
  assert.equal(reward(complete, { events: [] }), undefined);
  assert.equal(
    reward({ ...complete, rewardEventId: "e-1" }, ledger),
    undefined,
  );
  assert.equal(reward({ ...complete, objectiveId: "core" }, ledger), undefined);
});
