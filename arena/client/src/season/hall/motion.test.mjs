import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, sample } from "./motion.ts";

const pose = (x, y, z) => ({ id: "p1-scout", owner: "p1", x, y, z });
function track(a, b, gap = 1) {
  const first = advance(
    { tick: 10, storey: 5000, actors: [a] },
    undefined,
    0,
    1000,
  );
  return advance(
    { ...first.view, tick: 10 + gap, actors: [b] },
    first,
    1000,
    1000,
  );
}
test("both flights remain attached to the 1:2 plane up and down", () => {
  for (const [x, base] of [
    [3900, 0],
    [31500, 5000],
  ]) {
    const a = pose(x, 16000, base + 3000),
      b = pose(x, 20000, base + 5000);
    for (const m of [track(a, b, 2), track(b, a, 2)]) {
      for (let t = 1050; t < 2000; t += 50) {
        const [p] = sample(m, t);
        assert.equal(p.surface, "stair");
        assert.equal((p.z - base) * 2, p.y - 10000);
      }
    }
  }
});

test("skipped corner, incorrect slope or a stale gap never cuts through a floor", () => {
  const a = pose(3900, 18000, 4000);
  for (const b of [pose(4500, 20000, 5000), pose(3900, 22000, 5000)]) {
    const m = track(a, b, 2);
    assert.equal(m.duration, 0);
    assert.equal(sample(m, 1000)[0].y, b.y);
  }
  assert.equal(track(a, pose(3900, 20000, 5000), 3).duration, 0);
});

test("a new room, layout or owner cannot inherit a trajectory", () => {
  const m = track(pose(14000, 14400, 5000), pose(16000, 14400, 5000));
  const b = pose(18000, 14400, 5000);
  for (const change of [
    { roomId: "new" },
    { layoutId: "new" },
    { actors: [{ ...b, owner: "p2" }] },
  ]) {
    const next = advance(
      { ...m.view, actors: [b], tick: 12, ...change },
      m,
      2000,
      1000,
    );
    assert.equal(next.duration, 0);
  }
  assert.equal(sample(m, 1500)[0].x, 15000);
  assert.equal(sample(m, 4000)[0].x, 16000);
});
