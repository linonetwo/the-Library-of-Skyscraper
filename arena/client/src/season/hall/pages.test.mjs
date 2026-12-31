import assert from "node:assert/strict";
import { test } from "node:test";
import { shelfIn, pinAt, nextReading } from "./pages/shelf.ts";
import { example } from "./pages/example.ts";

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
