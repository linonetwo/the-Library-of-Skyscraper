import test from "node:test";
import assert from "node:assert/strict";
import { intersects, selectInkCues } from "../src/spells/liveInk.ts";
import { project } from "../src/isoGeometry.ts";

const actorId = "a", targetId = "guardian", roomId = "room";
const point = { x: 1, y: -1 };
const foot = { x: 0, y: 32 };
const tip = { x: 23, y: -112 };
const release = { x: 61, y: -50 };
const pose = { ...foot, id: actorId, animation: "cast", staffTip: tip, castReleaseTip: release };
const cast = { targetId, skillId: "ink-strike", startedTick: 10, releaseTick: 12, endsTick: 14 };
function frame(tick, phase) {
  const state = { actorId, weapon: "staff", cast: { ...cast, phase: tick < 12 ? "chanting" : "release" } };
  const tactical = { action: "cast", actorId, targetId, phase, values: {} };
  if (phase === "released") Object.assign(tactical, {
    values: { hpBefore: 80, hpAfter: 64 }, targetPosition: point,
  });
  return {
    sessionId: "s", simulationVersion: 8, tick, tickDurationMs: 500,
    actors: [{ id: actorId, roomId, hp: 84, worldPosition: { x: 0.5, y: 0.5 } }],
    enemies: [{ id: targetId, roomId, worldPosition: { x: 2, y: 2 } }],
    rooms: [{ id: roomId }],
    worldMap: { rooms: [{ id: roomId, center: { x: 0, y: 0 }, floorHalfSize: 2 }] },
    tactics: { actorStates: [state] },
    events: phase ? [{ id: 7, tick, tactical }] : [],
  };
}
const sample = (s, t, poses = [pose]) => selectInkCues(s, t, poses, 500);

test("chant follows the current registered tip on [start,release), not a command", () => {
  const s = frame(10, "started");
  assert.deepEqual(sample(s, 4999), []);
  assert.equal(sample(s, 5000)[0].tip, tip);
  assert.equal(sample(s, 5500)[0].age, 0.5);
  assert.deepEqual(sample(s, 6000), []);
  assert.deepEqual(sample(s, 5200, [{ ...pose, animation: "idle" }]), []);
  s.tactics.actorStates[0].weapon = "unarmed";
  assert.deepEqual(sample(s, 5200), []);
  s.tactics.actorStates = [];
  s.events[0].tactical.phase = "rejected";
  assert.deepEqual(sample(s, 5200), []);
});

test("same-tick interruption replaces charge, never stamps, expires and cannot chase a later pose", () => {
  const s = frame(11, "interrupted");
  s.events[0].tactical.targetPosition = point;
  const [broken] = sample(s, 5500);
  assert.equal(broken.kind, "break");
  assert.equal(broken.tip, tip);
  assert.equal(sample(s, 5500).length, 1);
  assert.deepEqual(sample(s, 5749, [{ ...pose, animation: "down" }])[0].tip, foot);
  assert.deepEqual(sample(s, 5750), []);
  assert.deepEqual(sample(s, 5500, []), []);
  assert.deepEqual(sample({ ...s, tick: 12 }, 5500), []);
});

test("only a confirmed hit uses the historical point; no later, hidden or unrelated source", () => {
  const s = frame(12, "released");
  const [hit] = sample(s, 6000);
  assert.deepEqual(hit.impact, project(point.x, point.y));
  assert.equal(hit.tip, release);
  assert.equal(sample({ ...s, actors: [] }, 6000)[0].tip, undefined);
  assert.equal(sample({ ...s, tick: 13 }, 6200)[0].tip, undefined);
  assert.deepEqual(sample(s, 6500), []);
  s.events[0].tactical.values.hpAfter = 80;
  assert.deepEqual(sample(s, 6000), []);
  s.events[0].tactical.values.hpAfter = 64;
  delete s.events[0].tactical.targetPosition;
  assert.deepEqual(sample(s, 6000), []);
});

test("room layout is not visibility; reject missing targets, closed rooms and off-floor impacts", () => {
  const s = frame(12, "released");
  for (const hidden of [{ enemies: [] }, { rooms: [] }, { worldMap: undefined },
    { simulationVersion: 7 }, { tactics: undefined }])
    assert.deepEqual(sample({ ...s, ...hidden }, 6000), []);
  s.events[0].tactical.targetPosition = { x: 2.51, y: 0 };
  assert.deepEqual(sample(s, 6000), []);
  assert.deepEqual(sample({ ...frame(10), rooms: [] }, 5000), []);
});

test("rotated brushes crossing a camera edge survive, fully offscreen pieces are culled", () => {
  const view = { left: 0, top: 0, right: 100, bottom: 100 };
  const at = { x: 50, y: -15 };
  assert.equal(intersects(view, at, 20, 4, 0), false);
  assert.equal(intersects(view, at, 20, 4, Math.PI / 2), true);
  assert.equal(intersects(view, { x: 229, y: 50 }, 128, 64, 0), false);
});

test("seek and pause reconstruct the same sample and sessions do not share event keys", () => {
  const a = frame(12, "released");
  const before = sample(a, 6200);
  sample(frame(11, "interrupted"), 5500);
  assert.deepEqual(sample({ ...a, paused: true }, 6200), before);
  assert.notEqual(sample({ ...a, sessionId: "other" }, 6200)[0].key, before[0].key);
});
