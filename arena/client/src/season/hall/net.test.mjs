import { test } from "node:test";
import assert from "node:assert/strict";
import { advance } from "./motion.ts";
import { fields, bindings, tension } from "./net/field.ts";

const center = { x: 19200, y: 15000, z: 0 };
const pve = {
  ...center,
  id: "pve:5:0",
  owner: "pve",
  hp: 80,
  surface: "floor",
};
const guard = {
  ...center,
  x: 16800,
  id: "g",
  owner: "p1",
  hp: 100,
  role: "guard",
};
const net = {
  id: "10:g",
  center,
  startTick: 12,
  untilTick: 18,
  radius: 1500,
  affected: [pve.id],
  polygon: [
    [1500, 0],
    [0, 1500],
    [-1500, 0],
    [0, -1500],
  ].map(([x, y]) => ({
    x: center.x + x,
    y: center.y + y,
    z: 0,
  })),
};
const view = (tick, nets, casts) => ({
  tick,
  roomId: "resource",
  layoutId: "v1",
  width: 36000,
  depth: 30000,
  storey: 5000,
  actors: [pve, guard],
  nets,
  casts,
});
const start = {
  id: "10:g:started",
  castId: "10:g",
  phase: "started",
  skillId: "slow-net",
  origin: guard,
  destination: center,
  source: "g",
  target: null,
  damage: 0,
  tick: 10,
  releaseTick: 12,
  impact: null,
};
const step = (v, before) => advance(v, before, v.tick * 1000, 1000, "p1");

test("nets are current, bounded, level footprints; invalid geometry never becomes a disc", () => {
  assert.deepEqual(fields(view(12)), []);
  assert.deepEqual(fields(view(11, [net])), []);
  assert.deepEqual(fields(view(12, [net, net])), [net]);
  assert.deepEqual(fields(view(18, [net])), []);
  for (const polygon of [
    [],
    net.polygon.slice(1, 3),
    null,
    [...net.polygon, { ...center, z: 5000 }],
    [...net.polygon, { ...center, x: 23000 }],
  ])
    assert.deepEqual(fields(view(13, [{ ...net, polygon }])), []);
  assert.equal(tension(net, 12, false), 0);
  assert.equal(tension(net, 15.5, false), 0.5);
  assert.ok(tension(net, 17.75, false) > 0.5);
  assert.equal(tension(net, 12, true), tension(net, 17.9, true));
  assert.equal(tension(net, 18, true), undefined);
});

test("only authorized living PvE feet on this deck bind; entry is edge-triggered across overlapping nets", () => {
  const all = { ...net, affected: [pve.id, guard.id, "hidden"] };
  assert.deepEqual(bindings(all, [pve, guard]), [pve]);
  for (const change of [
    { z: 5000 },
    { surface: "stair" },
    { hp: 0 },
    { owner: "bot-3" },
    { id: "other" },
  ])
    assert.deepEqual(bindings(all, [{ ...pve, ...change }]), []);
  const empty = step(view(12, [{ ...net, affected: [] }]));
  const enter = step(view(13, [net]), empty);
  assert.deepEqual([...enter.weave.entering], [pve.id]);
  const overlap = step(view(14, [net, { ...net, id: "10:other" }]), enter);
  assert.equal(overlap.weave.entering.size, 0);
  assert.deepEqual(step(view(15, []), overlap).weave.fields, []);
  assert.equal(step(view(16, [net])).weave.entering.size, 0);
});

test("rod, footprint and hit histories are independent, including visible failures", () => {
  const old = step(view(11, [], [start]));
  assert.deepEqual(old.weave.casts, [start]);
  for (const phase of ["released", "rejected", "interrupted"]) {
    const event = {
      ...start,
      phase,
      id: "10:g:" + phase,
      tick: 12,
      impact: phase === "released" ? center : null,
    };
    const now = step(view(12, [], [event, start, event]), old);
    assert.deepEqual(now.weave.casts, [event]);
    assert.deepEqual(now.weave.fields, []);
    assert.deepEqual([now.folds, now.casts, now.hits], [[], [], []]);
    assert.deepEqual(step(view(12, [net], [event])).weave.casts, []);
    const next = step(view(13, [net], [event]), now);
    assert.deepEqual(next.weave.fields, [net]);
    assert.deepEqual(next.weave.casts, []);
  }
  for (const cue of [
    { ...start, source: null },
    { ...start, damage: 3 },
    { ...start, destination: { ...center, z: 5000 } },
  ])
    assert.deepEqual(step(view(11, [], [cue])).weave.casts, []);
});
