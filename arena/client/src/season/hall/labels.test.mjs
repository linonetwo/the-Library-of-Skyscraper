import assert from "node:assert/strict";
import { test } from "node:test";
import { combatText, place, slows } from "./labels.ts";

test("a front unit never sends a vertical leader through the rear scout", () => {
  for (const width of [390, 1280]) {
    const x = width / 2 - 40;
    const scout = { x: x - 36, y: 212, w: 72, h: 147 };
    const pve = { ...scout, y: 252, h: 156 };
    const bodies = [scout, pve];
    const rear = place(scout, 104, 24, width, 800, [], bodies);
    for (const h of [24, 46]) {
      const front = place(pve, 104, h, width, 800, [rear], bodies);
      assert.ok(front.x > x + 36 || front.x + front.w < x - 36);
    }
  }
});

test("short labels distinguish player, rival and PvE in both languages", () => {
  const zh = combatText("zh-CN");
  assert.deepEqual(
    [zh.own, zh.rival, zh.pve, zh.slow(4)],
    ["我方", "对方", "PvE", "缓速 4拍"],
  );
  const en = combatText("en-GB");
  assert.deepEqual(
    [en.own, en.rival, en.pve, en.slow(1), en.slow(4)],
    ["Ally", "Rival", "PvE", "Slow · 1 tick", "Slow · 4 ticks"],
  );
});

test("one countdown per authorized target, never per cast or nearby sprite", () => {
  const a = { id: "sentry", owner: "pve", hp: 60, z: 0 };
  const actors = [
    a,
    { ...a, id: "guard", owner: "one" },
    { ...a, id: "other" },
  ];
  const n = {
    startTick: 79,
    untilTick: 85,
    center: { z: 0 },
    affected: [a.id, "guard", "unseen"],
  };
  const fields = [n, { ...n, untilTick: 83 }];
  assert.deepEqual([...slows(actors, fields, 81)], [[a.id, 4]]);
  for (const tick of [78, 85, 86])
    assert.equal(slows(actors, fields, tick).size, 0);
  for (const change of [{ hp: 0 }, { z: 5000 }, { surface: "stair" }])
    assert.equal(slows([{ ...a, ...change }], fields, 81).size, 0);
  assert.equal(slows(actors, [{ ...n, affected: [] }], 82).size, 0);
});

test("close melee keeps plaques off the controls, each other and the actors", () => {
  const bodies = [
    { x: 32, y: 245, w: 74, h: 156 },
    { x: 117, y: 210, w: 74, h: 150 },
    { x: 117, y: 275, w: 74, h: 156 },
  ];
  const occupied = [
    { x: 9, y: 14, w: 372, h: 56 },
    { x: 323, y: 80, w: 58, h: 144 },
  ];
  for (const body of bodies) {
    const b = place(
      body,
      105,
      body === bodies[2] ? 46 : 24,
      390,
      844,
      occupied,
      bodies,
    );
    assert.ok(b && b.x >= 8 && b.x + b.w <= 382);
    for (const r of [...occupied, ...bodies])
      assert.ok(
        b.x + b.w <= r.x ||
          r.x + r.w <= b.x ||
          b.y + b.h <= r.y ||
          r.y + r.h <= b.y,
      );
    occupied.push(b);
  }
  assert.equal(
    place({ ...bodies[0], x: -100 }, 60, 24, 390, 844, [], []),
    undefined,
  );
});
