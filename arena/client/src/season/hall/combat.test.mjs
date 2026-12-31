import { test } from "node:test";
import assert from "node:assert/strict";
import { impacts } from "./combat.ts";
import { actorDepth, behind, bounds, isCover, opacity } from "./cover.ts";
import { advance } from "./motion.ts";

const a = { id: "p1", owner: "one", hp: 100, x: 8000, y: 20100, z: 5000 };
const b = { id: "p2", owner: "two", hp: 70, x: 8000, y: 18200, z: 5000 };
const view = { roomId: "pcg:0:1", layoutId: "book", tick: 4, actors: [a, b] };
const hit = {
  id: "5:0",
  tick: 5,
  kind: "shot",
  source: b.id,
  target: a.id,
  damage: 15,
};
const next = { ...view, tick: 5, actors: [{ ...a, hp: 85 }, b] };
test("a spectator cannot turn a filtered event list into private combat cues", () => {
  assert.deepEqual(impacts(view, { ...next, events: [] }, 10, "spectator"), []);
  assert.deepEqual(impacts(view, { ...next, events: [] }, 10, a.owner), [
    { target: a.id, damage: 15, start: 10, strikes: [] },
  ]);
});
test("an HP decrease alone is one neutral reaction, not an inferred shot", () => {
  assert.deepEqual(impacts(view, next, 10), [
    { target: "p1", damage: 15, start: 10, strikes: [] },
  ]);
  for (const before of [
    undefined,
    next,
    { ...view, roomId: "other" },
    { ...view, layoutId: "other" },
    { ...view, actors: [b] },
    { ...view, actors: [{ ...a, owner: "changed" }] },
  ])
    assert.deepEqual(impacts(before, next, 10), []);
});
test("event history is silent on entrance and rolling duplicates don't stack on the HP delta", () => {
  const full = {
    ...next,
    events: [hit, hit, { ...hit, id: "5:1", kind: "melee", damage: 10 }],
  };
  assert.deepEqual(impacts(undefined, full, 10), []);
  const result = impacts(view, full, 10);
  assert.equal(result.length, 1);
  assert.equal(result[0].damage, 25);
  assert.deepEqual(
    result[0].strikes.map((s) => s.kind),
    ["shot", "melee"],
  );
  assert.deepEqual(impacts(full, { ...full, tick: 6 }, 11), []);
});
test("missing origin, old tick, tower and departed unit cannot leak a direction", () => {
  for (const source of [undefined, null, "unknown", a.id])
    assert.deepEqual(
      impacts(view, { ...next, events: [{ ...hit, source }] }, 10)[0].strikes,
      [],
    );
  assert.deepEqual(
    impacts(view, { ...next, tick: 6, events: [hit] }, 10)[0].strikes,
    [],
  );
  assert.deepEqual(
    impacts(view, { ...next, actors: [a], events: [hit] }, 10)[0].strikes,
    [],
  );
  assert.deepEqual(
    impacts(view, { ...next, actors: [b], events: [hit] }, 10),
    [],
  );
  const previous = advance(next, undefined, 10, 1000);
  const current = advance({ ...next, actors: [b] }, previous, 11, 1000);
  assert.deepEqual(
    current.tracks.map((t) => t.to.id),
    [b.id],
  );
});
test("a projected collision peels only the near face of the correct deck", () => {
  const west = {
    x: 9250,
    y: 21000,
    z: 5000,
    cover: "hall:west",
    size: [1100, 1800, 2500],
  };
  assert.equal(isCover(west), true);
  assert.equal(isCover({ ...west, cover: null }), false);
  assert.deepEqual(bounds(west), {
    x0: 8700,
    x1: 9800,
    y0: 20100,
    y1: 21900,
    top: 7500,
  });
  assert.equal(behind(west, a), true);
  assert.ok(actorDepth(a, [west]) < west.x + west.y);
  assert.ok(actorDepth({ ...a, y: 22000 }, [west]) > west.x + west.y);
  assert.ok(opacity(west, [a]) < 0.4);
  for (const p of [
    { ...a, y: 22000 },
    { ...a, x: 10000 },
    { ...a, x: 3000 },
    { ...a, z: 0 },
    { ...a, z: 10000 },
  ])
    assert.equal(opacity(west, [p]), 1);
  const east = { ...west, x: 26750, y: 9000, cover: "hall:east" };
  assert.equal(opacity(east, [{ ...a, x: 28000, y: 9700 }]), 1);
});
