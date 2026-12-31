import assert from "node:assert/strict";
import { test } from "node:test";
import { flightFrame } from "./bolt/framing.ts";
import { project } from "./model.ts";
import { guard, hall, target } from "../../../tests/bolt/fixture.mjs";

test("a stationary shot keeps both feet framed across the release boundary", () => {
  for (const size of [{ w: 390, h: 844 }, { w: 1280, h: 800 }]) {
    const shot = (n, t) => flightFrame(hall(n), hall(n).casts, guard, guard, 1.08, size, t, false);
    assert.deepEqual(shot(42, 42.99), shot(43, 43));
    assert.deepEqual(shot(42, 43), shot(44, 44));
    assert.equal(shot(45, 47).zoom, 1.08);
  }
});

test("bridge shots clear both HUDs while retaining the caster floor and bridge", () => {
  const v = hall(44);
  for (const size of [{ w: 390, h: 844 }, { w: 1280, h: 800 }]) {
    const frame = flightFrame(v, v.casts, guard, guard, 1.8, size, 44.5, false);
    assert.equal(frame.focus.z, guard.z);
    assert.ok(frame.window.y > v.bridge.y[1]);
    const eye = project(frame.focus);
    for (const actor of [guard, target]) {
      const foot = project(actor);
      const x = (foot.x - eye.x) * frame.zoom + size.w / 2;
      const y = (foot.y - eye.y) * frame.zoom + size.h / 2;
      assert.ok(x >= 20 && x <= size.w - 20);
      assert.ok(y - 210 * frame.zoom >= 75 && y <= size.h - 75);
    }
  }
});

test("another caster or an interrupted windup leaves the tracked actor in control", () => {
  const v = hall(42);
  const frame = (cue) => flightFrame(v, [cue], guard, guard, 1, { w: 390, h: 844 }, 42, true);
  assert.equal(frame({ ...v.casts[0], source: "p2-guard" }), undefined);
  assert.equal(frame({ ...v.casts[0], phase: "interrupted" }), undefined);
  assert.equal(frame(v.casts[0]).focus.z, guard.z);
  v.actors = [guard];
  assert.equal(frame(v.casts[0]), undefined);
});
