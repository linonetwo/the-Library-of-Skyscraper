import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, sample } from "./motion.ts";
import { folds } from "./blink/cues.ts";
import { foldPose } from "./blink/pose.ts";

// p1 guard, bridge columns enabled, hall-step:29 → hall-step:30.
const origin = { x: 17400, y: 15600, z: 5000 };
const destination = { ...origin, x: 19469 };
const guard = {
  id: "p1-guard",
  role: "guard",
  owner: "p1",
  hp: 100,
  surface: "bridge",
};
const start = {
  skillId: "blink",
  castId: "10:p1-guard",
  id: "10:p1-guard:started",
  source: guard.id,
  phase: "started",
  tick: 10,
  releaseTick: 12,
  origin,
  destination,
  target: null,
  damage: null,
  impact: null,
};
function end(phase, tick = 12) {
  return {
    ...start,
    phase,
    tick,
    damage: 0,
    id: `${start.castId}:${phase}`,
    impact: phase === "released" ? destination : null,
  };
}
const done = end("released");
function view(tick, casts, p = origin) {
  return {
    tick,
    casts,
    roomId: "hall",
    layoutId: "pcg",
    depth: 30000,
    width: 36000,
    storey: 5000,
    events: [],
    actors: [{ ...guard, ...p }],
  };
}
const wait = view(11, [start]);
const arrive = view(12, [done], destination);

test("blink never walks or attacks, even on a missed release poll", () => {
  const old = advance(wait, undefined, 0, 1000);
  for (const v of [arrive, view(13, [done], destination)]) {
    const next = advance(v, old, 1000, 1000);
    assert.equal(next.folds.length, v.tick === 12 ? 1 : 0);
    assert.deepEqual(next.casts, []);
    assert.deepEqual(next.hits, []);
    const [foot] = sample(next, 1050);
    assert.equal(foot.x, destination.x);
    assert.equal(foot.stride, undefined);
  }
  const legacy = advance(view(12, undefined, destination), old, 1000, 1000);
  assert.equal(sample(legacy, 1500)[0].x, (origin.x + destination.x) / 2);
});

test("interruption and rejection close here, never at the plan", () => {
  for (const event of [end("rejected"), end("interrupted", 11)]) {
    const [f] = folds(
      view(event.tick, [event, start, event]),
      view(10, [start]),
    );
    assert.equal(f.landing, undefined);
    assert.equal(foldPose(f, event.tick + 0.2, false).phase, 1);
    assert.equal(foldPose(f, event.tick + 0.71, false), undefined);
  }
});

test("an authorized impact and live, matching guard are required", () => {
  for (const cue of [
    { ...done, impact: null },
    { ...done, damage: 1 },
    { ...done, target: "s" },
    { ...done, origin: { ...origin, z: 0 } },
    { ...done, origin: { ...origin, x: 12000 } },
    { ...done, source: null },
    { ...done, impact: origin },
  ])
    assert.deepEqual(folds(view(12, [cue], destination), wait), []);
  for (const actors of [
    [],
    [{ ...guard, ...destination, hp: 0 }],
    [{ ...guard, ...origin }],
  ])
    assert.deepEqual(folds({ ...arrive, actors }, wait), []);
  assert.deepEqual(folds(arrive), []);
  assert.deepEqual(folds(arrive, { ...wait, roomId: "elsewhere" }), []);
});

test("the old silhouette disappears before arrival; repeated ticks and low motion are stable", () => {
  const [f] = folds(arrive, wait);
  for (let i = 0; i < 100; i++) {
    const pose = foldPose(f, 12 + i / 100, false);
    assert.equal(pose.source * pose.body, 0);
    assert.ok(pose.frame >= 3 && pose.frame <= 7);
  }
  assert.equal(foldPose(f, 13, false), undefined);
  assert.deepEqual(foldPose(f, 12, true), foldPose(f, 12.9, true));
  const first = advance(arrive, advance(wait, undefined, 0, 1000), 1000, 1000);
  const again = advance({ ...arrive }, first, 1500, 1000);
  assert.equal(again.start, first.start);
  assert.deepEqual(again.folds, [f]);
  assert.deepEqual(
    advance({ ...arrive, actors: [] }, again, 1700, 1000).folds,
    [],
  );
});
