import assert from "node:assert/strict";
import { test } from "node:test";
import { shelfIn, pinAt, nextReading } from "./pages/shelf.ts";
import { example } from "./pages/example.ts";
import { blinkCode } from "./pages/blink.ts";
import ts from "typescript";

const roomId = "pcg:0:0";
const position = { x: 9250, y: 21000, z: 5000 };
const rack = {
  ...position,
  kind: "Archive",
  cover: "hall:west",
  size: [1100, 1800, 2500],
};
const me = { id: "p1-gatherer", owner: "p1", roomId, hp: 100, cargo: 5 };
const view = { roomId, tick: 61, actors: [me], furniture: [rack] };
const page = {
  key: '7·水 / β "原文"',
  identifiedAtTick: 42,
  expiresAtTick: 120,
  recipe: { cargo: 1, compute: 1, supplies: 1 },
};
const shelf = {
  roomId,
  shelfId: roomId,
  position,
  edgeId: rack.cover,
  experimentCost: 3,
  candidate: page,
};
const receipt = {
  action: "invokePage",
  actorId: me.id,
  shelfId: roomId,
  tick: 52,
  supplies: 2,
};
const state = {
  season: { tick: 61 },
  player: { id: me.owner },
  actors: [me],
  pages: {
    shelves: [shelf],
    receipts: [receipt, { ...receipt, shelfId: "pcg:0:1" }],
  },
};

const guard = { id: "p1-guard", owner: me.owner, hp: 100 };
const learned = {
  ...state,
  actors: [me, guard],
  blink: {
    known: true, actorId: guard.id, learnedAtTick: 40,
    readyTick: 67, shelfId: roomId, landings: [{ id: "hall-step:3" }],
  },
  ink: { energy: 2, maxEnergy: 3, busyUntil: 62, castReadyTick: 100, last: null },
};

test("blink belongs to the learning shelf and the private guard, not the page lifetime", () => {
  const read = patch => shelfIn(view, { ...learned, ...patch }).blink;
  assert.equal(shelfIn(view, state).blink, undefined);
  assert.equal(read({ blink: { ...learned.blink, known: false } }), undefined);
  assert.equal(read({ blink: { ...learned.blink, shelfId: "other" } }), undefined);
  assert.equal(read({ actors: [me, { ...guard, owner: "p2" }] }), undefined);
  assert.equal(read({}).cooldown, 6);
  assert.equal(read({ season: { tick: 120 } }).learned, 40);
});

test("only a released private blink has an actual landing", () => {
  const last = {
    actorId: guard.id, skillId: "blink", startedTick: 59, tick: 61,
    origin: { x: 16800, y: 15600, z: 0 },
    impact: { x: 14989, y: 15600, z: 0 }, phase: "released",
  };
  const receipt = patch => shelfIn(view, {
    ...learned, ink: { ...learned.ink, last: { ...last, ...patch } },
  }).blink.receipt;
  assert.equal(receipt({}).origin, "(16.8, 15.6, 0)");
  assert.equal(receipt({}).impact, "(14.989, 15.6, 0)");
  assert.equal(receipt({ skillId: "inkStrike" }), null);
  assert.equal(receipt({ actorId: "p2-guard" }), null);
  for (const [reason, label] of [
    ["heavyHit", "遭受重击"], ["actorDowned", "守卫倒地"],
    ["surfaceBlocked", "起点改变或落脚处失效"], ["chantMismatch", "咏唱步骤不符"],
  ]) {
    const phase = reason.includes("chant") || reason === "surfaceBlocked" ? "rejected" : "interrupted";
    const r = receipt({ phase, reason });
    assert.equal(r.impact, null);
    assert.equal(r.reason, label);
  }
});

test("the copied lesson waits for a real step and only tries once", async () => {
  const { outputText } = ts.transpileModule(blinkCode, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const rule = await import(`data:text/javascript,${encodeURIComponent(outputText)}`);
  // Decision 66 settles on tick 67, exactly at both exclusive end ticks.
  const ink = { ...learned.ink, busyUntil: 67, releaseTick: null };
  const ctx = { world: { blink: learned.blink }, player: { ink }, tick: 66, memory: {} };
  const { intents, memoryPatch } = rule.decide(ctx);
  assert.equal(intents[0].targetId, "hall-step:3");
  assert.equal(intents[0].actorId, guard.id);
  assert.equal(intents[0].skillId, "blink");
  for (const change of [
    { tick: 65 }, { memory: memoryPatch.set }, { world: {} },
    { world: { blink: { ...learned.blink, readyTick: 68 } } },
    { player: { ink: { ...ink, releaseTick: 67 } } },
    { world: { blink: { ...learned.blink, landings: [] } } },
    { player: { ink: { ...learned.ink, energy: 0 } } },
    { player: { ink: { ...learned.ink, busyUntil: 68 } } },
  ]) assert.deepEqual(rule.decide({ ...ctx, ...change }).intents, []);
});

test("only an occupied personal room with a matching west Archive has an entry", () => {
  assert.equal(shelfIn(view, state).rack, rack);
  for (const changed of [
    { pages: undefined },
    { actors: [] },
    { actors: [{ ...me, hp: 0 }] },
    { player: { id: "p2" } },
    { pages: { shelves: [] } },
  ])
    assert.equal(shelfIn(view, { ...state, ...changed }), undefined);
  for (const changed of [
    { roomId: "pcg:1:2" },
    { actors: [] },
    { furniture: [] },
    { furniture: [{ ...rack, kind: "SteamWall" }] },
    { furniture: [{ ...rack, x: rack.x + 1 }] },
    { furniture: [{ ...rack, cover: "hall:east" }] },
  ])
    assert.equal(shelfIn({ ...view, ...changed }, state), undefined);
});

test("the crown pin disappears offscreen and on a different section", () => {
  const pin = pinAt(rack, rack, 1, 390, 844);
  assert.equal(pin.x, 195);
  assert.ok(pin.y > 220 && pin.y < 230);
  for (const eye of [
    { ...rack, z: 0 },
    { ...rack, z: 7500 },
    { ...rack, x: 15000 },
  ])
    assert.equal(pinAt(rack, eye, 1, 390, 844), undefined);
});

test("current recipe never masquerades as the actual reward or survives expiry", () => {
  const info = shelfIn(view, state);
  assert.equal(info.recipe.supplies, 1);
  assert.deepEqual(info.receipts, [receipt]);
  const expired = shelfIn({ ...view, tick: 120 }, state);
  assert.equal(expired.page, null);
  assert.equal(expired.recipe, null);
  assert.deepEqual(expired.receipts, [receipt]);
  const pending = shelfIn(view, {
    ...state,
    pages: {
      receipts: [],
      shelves: [{ ...shelf, candidate: { ...page, identifiedAtTick: null } }],
    },
  });
  assert.equal(pending.recipe, null);
  assert.match(example(expired, me.id).code, /scanShelf/);
  assert.match(example(pending, me.id).code, /identifyShelf/);
  assert.doesNotMatch(example(pending, me.id).code, /invokePage/);
  const { code } = example(info, me.id);
  assert.ok(code.includes(JSON.stringify(page.key)));
  assert.match(code, /invokePage: \{ actorId, shelfId, key: page.key \}/);
});

test("only new successful local receipts turn a page, not first load or repeated polls", () => {
  const info = shelfIn(view, state);
  const tick = info.tick;
  const change = { ...receipt, tick, blockedReason: null };
  const next = (r) => ({ ...info, tick: tick + 1, receipts: [r] });
  const seen = next(change);
  const turn = nextReading(info, seen, undefined, 100);
  assert.equal(turn.receipt.supplies, 2);
  assert.equal(nextReading(undefined, seen, undefined, 100), undefined);
  assert.equal(nextReading(seen, seen, turn, 360), turn);
  assert.equal(nextReading(seen, seen, turn, 1300), undefined);
  assert.equal(nextReading(seen, undefined, turn, 500), undefined);
  for (const patch of [
    { tick: tick - 2 },
    { blockedReason: "pageChanged" },
    { supplies: 0 },
    { actorId: "p2-guard" },
  ]) {
    assert.equal(
      nextReading(info, next({ ...change, ...patch }), undefined, 100),
      undefined,
    );
  }
});
