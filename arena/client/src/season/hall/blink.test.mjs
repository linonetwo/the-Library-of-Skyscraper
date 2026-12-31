import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, sample } from "./motion.ts";
import { folds } from "./blink/cues.ts";
import { foldPose, presented } from "./blink/pose.ts";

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
    assert.equal(next.folds.length, 1);
    assert.equal(next.folds[0].finish, v.tick === 12 ? "pending" : "tail");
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
  assert.deepEqual(again.folds, first.folds);
  assert.deepEqual(
    advance({ ...arrive, actors: [] }, again, 1700, 1000).folds,
    [],
  );
});

const observe = (v, old, player = "p1") =>
  advance(v, old, v.tick * 1000, 1000, player);
const late = view(13, [done], destination);

test("only the witnessed result gets a half-tick tail, with no second departure", () => {
  for (const phase of ["released", "rejected", "interrupted"]) {
    const landed = phase === "released";
    const tick = phase === "interrupted" ? 11 : 12;
    const before = observe(view(tick - 1, [start]));
    const event = end(phase, tick);
    const after = view(tick + 1, [event, event], landed ? destination : origin);
    const next = observe(after, before);
    assert.equal(next.folds.length, 1);
    const [tail] = next.folds;
    assert.equal(tail.finish, "tail");
    assert.deepEqual(tail.landing, landed ? destination : undefined);
    const sample = foldPose(tail, tick + 1, false);
    assert.equal(sample.phase, landed ? 3 : 1);
    assert.equal(sample.body, 1);
    assert.equal(sample.source, 0);
    assert.equal(foldPose(tail, tick + 1.5, false), undefined);
    const again = advance({ ...after }, next, next.start + 320, 1000, "p1");
    assert.equal(again.start, next.start);
    assert.deepEqual(again.folds, next.folds);
    assert.deepEqual(observe({ ...after, tick: tick + 2 }, again).folds, []);
  }
});

test("a cancelled or early frame can finish, a painted outcome cannot replay", () => {
  for (const phase of ["released", "rejected"]) {
    const p = phase === "released" ? destination : origin;
    const event = end(phase);
    const terminal = observe(view(12, [event], p), observe(wait));
    const [f] = terminal.folds;
    const next = view(13, [event], p);
    assert.equal(observe(next, terminal).folds[0].finish, "tail");
    presented(f, foldPose(f, 12.04, false));
    assert.equal(observe(next, terminal).folds[0].finish, "tail");
    presented(f, foldPose(f, 12.55, false));
    assert.deepEqual(observe(next, terminal).folds, []);
  }
});

test("historical finishes never transfer to another observer, cast, room or foot", () => {
  const old = observe(wait);
  for (const before of [
    undefined,
    observe(view(11, [])),
    observe({ ...wait, actors: [] }),
    observe({ ...wait, roomId: "other" }),
    observe({ ...wait, layoutId: "other" }),
    observe(wait, undefined, "p2"),
    observe(view(11, [{ ...start, castId: "else" }])),
    observe(
      view(11, [{ ...start, destination: { ...destination, x: 18400 } }]),
    ),
  ])
    assert.deepEqual(observe(late, before).folds, []);
  for (const next of [
    view(14, [done], destination),
    view(13, [done], origin),
    view(13, [end("rejected")], destination),
    view(13, [{ ...done, impact: null }], destination),
    view(13, [{ ...done, origin: { ...origin, x: 17500 } }], destination),
    { ...late, actors: [] },
  ])
    assert.deepEqual(observe(next, old).folds, []);
});
