import { test } from "node:test";
import assert from "node:assert/strict";
import { bodySizes, framing, railLayer } from "./framing.ts";
import { project } from "./model.ts";
import { footing } from "./footing.ts";

const view = { width: 36000, depth: 30000 };
const party = [-600, 0, 600].map((offset, i) =>
  Object.freeze({
    id: String(i),
    owner: "p1",
    x: 17744,
    y: 15000 + offset,
    z: 5000,
  }),
);

test("compact bridge group stays pinned to every original sole", () => {
  const sizes = bodySizes(party);
  const eye = project(framing(view, party, party[1]));
  for (const a of party) {
    const p = project(a);
    const scale = sizes.get(a.id);
    assert.ok(scale >= 0.82 && scale < 0.9);
    assert.equal(p.x * scale + p.x * (1 - scale), p.x);
    assert.ok(Math.abs(p.y * scale + p.y * (1 - scale) - p.y) < 1e-8);
  }
  assert.equal(eye.x, project(party[1]).x);
  assert.ok(Math.abs(eye.y - project(party[1]).y + 52) < 1e-8);
});

test("neither enemies nor silhouettes on a different deck affect squad framing", () => {
  const a = party[0];
  const neighbours = [
    a,
    { ...a, id: "enemy", owner: "p2" },
    { ...a, id: "above", z: 10000 },
  ];
  assert.deepEqual(framing(view, neighbours, a), framing(view, [a], a));
  assert.equal(bodySizes(neighbours).get(a.id), 1);
});

test("a stair landing never advances the section above the followed feet", () => {
  const a = { ...party[0], x: 31400, y: 19999, z: 9999.5 };
  const b = { ...party[1], x: 32000, y: 20000, z: 10000 };
  const eye = framing(view, [a, b], a);
  assert.ok(project(a).x < project(eye).x && project(eye).x < project(b).x);
  assert.equal(eye.z, a.z);
});

test("near lens preserves the selected full body and its true sole", () => {
  const focus = party[1];
  const sizes = bodySizes(party, focus.id);
  const height = ((1800 * Math.sqrt(6144)) / 1000) * 1.08 * sizes.get(focus.id);
  assert.ok(height > 140 && height < 150);
  assert.ok(sizes.get(focus.id) > sizes.get(party[0].id));
});

test("both spans and the shared post sort behind a silhouette at their join", () => {
  const a = { x: -64, y: 50 };
  const b = { x: 0, y: 82 };
  const c = { x: 64, y: 114 };
  const actors = [{ x: 0, y: 0, size: 0.95, depth: 5000 }];
  for (const [start, end] of [
    [a, b],
    [b, b],
    [b, c],
  ]) {
    const item = railLayer(start, end, 7000, actors);
    assert.ok(item.opacity < 0.2);
    assert.ok(item.depth < actors[0].depth);
  }
  assert.deepEqual(railLayer(a, b, 7000, []), { depth: 7000, opacity: 1 });
  const far = { x: 180, y: 20 };
  assert.equal(railLayer(far, far, 7000, actors).opacity, 1);
});

test("boot supports share the tread rise and blend through each lip both ways", () => {
  const slope = (z) => footing(z, 5000, 10000, 0.95);
  const east = slope(7000);
  assert.ok(east.toe(16) > 7 && east.toe(-16) < -7);
  assert.ok(Math.abs(east.toe(16) + east.toe(-16)) < 1e-8);
  // A projected 400 mm tread at normal scale is 25.6 local pixels deep.
  // The two boots are on opposite sides of the riser, not one flat patch.
  const step = footing(7000, 5000, 10000, 1);
  assert.deepEqual(step.contact(16), { start: -17.6, depth: 25.6 });
  assert.deepEqual(step.contact(-16), { start: -8, depth: 25.6 });
  for (const z of [0, 5000, 10000]) {
    assert.equal(slope(z).tilt, 0);
    assert.ok(Math.abs(slope(z).toe(16)) < 1e-8);
  }
  for (const x of [-16, 16]) {
    for (let z = 5001; z <= 10000; z++)
      assert.ok(Math.abs(slope(z).toe(x) - slope(z - 1).toe(x)) < 0.25);
  }
});
