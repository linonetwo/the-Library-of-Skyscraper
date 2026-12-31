import assert from "node:assert/strict";
import { test } from "node:test";
import { advance } from "./motion.ts";
import { sampleBolt } from "./bolt/segments.ts";
import { caption } from "./bolt/contact.ts";
import {
  board,
  cue,
  hall,
  hit,
  middle,
  muzzle,
  segment,
  target,
} from "../../../tests/bolt/fixture.mjs";

const step = (n, prev, changes, viewer = "p1", season = "s") =>
  advance({ ...hall(n), ...changes }, prev, n * 1000, 1000, viewer, season);

test("contact labels start at impact and distinguish bridge from real debit", () => {
  const blocked = hall(44, true).casts.at(-1);
  const hit = hall(45).casts.at(-1);
  assert.equal(caption(sampleBolt(blocked, 43.9, false)), undefined);
  assert.equal(caption(sampleBolt(blocked, 44.1, false), false), "桥板阻挡");
  assert.equal(caption(sampleBolt(blocked, 44.1, true), true), "Bridge");
  assert.equal(caption(sampleBolt(hit, 45.1, false)), "PvE −12");
  assert.equal(caption(sampleBolt({ ...hit, damage: 4 }, 45.1, true)), "PvE −4");
});

test("release has no projectile, adjacent observations play only the swept segment", () => {
  const windup = step(42);
  assert.equal(windup.bolts[0].phase, "started");
  const release = step(43, windup);
  assert.equal(sampleBolt(release.bolts[0], 43, false), undefined);
  const [first] = step(44, release).bolts;
  assert.deepEqual(sampleBolt(first, 43, false).head, muzzle);
  assert.deepEqual(sampleBolt(first, 43.5, false).head, {
    x: 18017,
    y: 16423,
    z: 4885.5,
  });
  assert.equal(sampleBolt(first, 44, false), undefined);
  assert.deepEqual(
    sampleBolt(first, 43.1, true),
    sampleBolt(first, 43.9, true),
  );
  // Missing seq 2 does not manufacture a chord from the muzzle.
  const skipped = step(45, release, {
    actors: [],
    casts: hall(45).casts.slice(-1),
  });
  const last = skipped.bolts[0];
  assert.deepEqual(sampleBolt(last, 44, false).head, middle);
  assert.equal(sampleBolt(last, 44.99, false).phase, "flight");
  assert.deepEqual(sampleBolt(last, 45, false).head, hit);
  assert.equal(sampleBolt(last, 45.8, false), undefined);
  assert.deepEqual(skipped.casts, []);
});

test("a hit outlives a removed target, never follows a moved actor or doubles the HP fallback", () => {
  const first = step(44, step(43));
  const reported = hall(45).casts.at(-1);
  const impact = step(45, first, {
    casts: [reported, reported],
    events: undefined,
    actors: [{ ...target, x: 22000, hp: 68 }],
  });
  assert.deepEqual(impact.hits, []);
  assert.equal(impact.bolts.length, 1);
  const [last] = step(46, impact, { actors: [] }).bolts;
  assert.deepEqual(sampleBolt(last, 45.1, false).head, hit);
  assert.equal(step(47, impact).bolts.length, 0);
});

test("repeat, redaction, seek, reentry and changes of viewpoint cannot replay a result", () => {
  const live = step(45, step(44));
  const again = advance(hall(45), live, 45900, 1000, "p1", "s");
  assert.equal(again.start, live.start);
  assert.deepEqual(again.bolts, live.bolts);
  for (const motion of [
    step(45),
    step(44, live),
    step(45, live, { casts: [] }),
    step(45, live, { roomId: "new" }),
    step(45, live, { layoutId: "new" }),
    step(45, live, {}, "p2"),
    step(45, live, {}, "p1", "next"),
    step(45, step(45, live, { casts: [] })),
  ])
    assert.deepEqual(motion.bolts, []);
});

test("board truncation, range, interruption, bad segments and unknown revisions fail closed", () => {
  const [block] = step(44, step(43), hall(44, true)).bolts;
  assert.equal(sampleBolt(block, 43.9, false).phase, "flight");
  assert.deepEqual(sampleBolt(block, 44, false).head, board);
  assert.equal(sampleBolt(block, 44, false).phase, "break");
  const ranged = cue(3, "miss", {
    segment: segment(middle, hit, 45),
    reason: "rangeEnd",
  });
  assert.equal(sampleBolt(ranged, 45, false), undefined);
  const stopped = cue(1, "interrupted", { tick: 42 });
  assert.deepEqual(
    step(42, step(41), { casts: [stopped, cue(0, "started")] }).bolts,
    [stopped],
  );
  for (const c of [
    { ...block, fxRevision: "quillFlight-v2" },
    { ...block, impact: hit },
    { ...block, segment: segment(muzzle, board, 45) },
    { ...block, target: "unseen" },
    { ...block, segment: undefined },
    { ...block, tick: 55 },
    { ...block, damage: 12 },
  ])
    assert.deepEqual(step(44, step(43), { casts: [c] }).bolts, []);
});
