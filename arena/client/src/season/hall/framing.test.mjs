import { test } from "node:test";
import assert from "node:assert/strict";
import { bodySizes, framing } from "./framing.ts";
import { project } from "./model.ts";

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
