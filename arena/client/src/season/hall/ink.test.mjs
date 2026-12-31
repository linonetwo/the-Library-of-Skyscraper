import { test } from "node:test";
import assert from "node:assert/strict";
import { selectCasts, pose } from "./ink/cues.ts";
import { advance } from "./motion.ts";

const p = { x: 16800, y: 15600, z: 0 },
  q = { x: 14300, y: 14400, z: 0 };
const guard = { ...p, id: "g", role: "guard", owner: "me", hp: 100 };
const scout = { ...q, id: "s", role: "scout", owner: "them", hp: 100 };
const start = {
  id: "a",
  castId: "one",
  tick: 10,
  skillId: "ink-strike",
  phase: "started",
  releaseTick: 12,
  source: "g",
  target: "s",
  origin: p,
};
const release = {
  ...start,
  id: "b",
  phase: "released",
  tick: 12,
  damage: 16,
  impact: q,
};
const view = (tick, casts, actors = [guard, scout]) => ({
  tick,
  casts,
  actors,
  events: [],
  width: 36000,
  depth: 30000,
  storey: 5000,
  layoutId: "a",
  roomId: "b",
});
const before = view(11, [start]);
const after = view(12, [start, release]);

test("entry resumes only a live start; rejected and stale history never play", () => {
  assert.deepEqual(
    selectCasts(before).map((c) => c.caster),
    ["g"],
  );
  for (const v of [
    after,
    view(12, [start]),
    view(10, [{ ...start, phase: "rejected" }]),
    view(10, [{ ...start, skillId: "other" }]),
    view(9, [start]),
  ])
    assert.deepEqual(selectCasts(v), []);
  assert.deepEqual(selectCasts(after, { ...before, roomId: "other" }), []);
  assert.deepEqual(selectCasts(after, { ...before, layoutId: "other" }), []);
  assert.deepEqual(selectCasts(view(13, [release]), before), []);
});

test("terminal cue wins out of order, no seal for interruption, no late tracking", () => {
  const stop = { ...start, phase: "interrupted", id: "c", tick: 11 };
  const [cut] = selectCasts(view(11, [stop, start]), view(10, [start]));
  assert.equal(cut.landing, undefined);
  assert.equal(pose(cut.cue, 11.2, false).phase, 1);
  assert.equal(pose(cut.cue, 11.7, false), undefined);
  for (const lost of [
    [],
    [scout],
    [{ ...guard, x: 12000 }],
    [{ ...guard, role: "scout" }],
  ])
    assert.deepEqual(
      selectCasts(view(11, [stop, start], lost), view(10, [start])),
      [],
    );
});

test("redacted caster, hidden victim and absent damage cannot synthesize a stroke", () => {
  const [mark] = selectCasts(view(12, [release], [scout]), before);
  assert.equal(mark.caster, undefined);
  assert.equal(mark.landing, q);
  for (const cue of [
    { ...release, target: null },
    { ...release, impact: null },
    { ...release, damage: 0 },
    { ...release, impact: { ...q, z: 5000 } },
  ])
    assert.equal(selectCasts(view(12, [cue]), before)[0]?.landing, undefined);
  assert.equal(
    selectCasts(view(12, [release], [guard]), before)[0]?.landing,
    undefined,
  );
});

test("one release + melee aggregate once; next tick only recovers", () => {
  const old = advance(before, undefined, 0, 1000);
  const next = advance(
    {
      ...after,
      casts: [release, start, release],
      events: [
        {
          id: "hit",
          tick: 12,
          kind: "melee",
          target: "s",
          source: "g",
          damage: 15,
        },
      ],
    },
    old,
    1000,
    1000,
  );
  assert.equal(next.casts.length, 1);
  assert.equal(next.hits.length, 1);
  assert.equal(next.hits[0].damage, 31);
  assert.equal(next.hits[0].strikes.length, 1);
  const recovery = advance(view(13, [release]), next, 2000, 1000);
  assert.equal(recovery.casts[0].landing, undefined);
  assert.equal(recovery.hits.length, 0);
  assert.deepEqual(
    advance(view(14, [release]), recovery, 3000, 1000).casts,
    [],
  );
});

test("registered phase boundaries are exclusive and reproducible", () => {
  assert.deepEqual(
    [10, 10.8, 11.7, 12, 12.6, 13, 13.4, 13.9].map(
      (t) => pose(t < 12 ? start : release, t, false).frame,
    ),
    [0, 1, 2, 3, 4, 5, 6, 7],
  );
  assert.equal(pose(start, 12, false), undefined);
  assert.equal(pose(release, 14, false), undefined);
  assert.deepEqual(pose(start, 10, true), pose(start, 11.8, true));
});

test("missing the release poll keeps only an observed, stationary target stamp", () => {
  const first = advance(before, undefined, 0, 1000);
  const late = advance(view(13, [release]), first, 2000, 1000);
  assert.equal(late.casts[0].caster, undefined);
  assert.equal(late.casts[0].landing, q);
  assert.equal(late.hits[0].damage, 16);
  assert.equal(late.hits[0].strikes.length, 0);
  assert.equal(
    advance(
      view(13, [release], [guard, { ...scout, x: 12500 }]),
      first,
      2000,
      1000,
    ).casts.length,
    0,
  );
  assert.equal(advance(view(14, [release]), first, 3000, 1000).casts.length, 0);
});

test("refreshing one tick rechecks visibility without rewinding the spell", () => {
  const first = advance(before, undefined, 100, 1000);
  const repeat = advance({ ...before }, first, 777, 1000);
  assert.equal(repeat.start, 100);
  assert.equal(repeat.casts.length, 1);
  const hidden = advance({ ...before, actors: [scout] }, repeat, 810, 1000);
  assert.equal(hidden.casts.length, 0);
  assert.equal(hidden.tracks.length, 1);
});
