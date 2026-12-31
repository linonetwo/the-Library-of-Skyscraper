import test from 'node:test';
import assert from 'node:assert/strict';
import { context, freeze } from './fixture.mjs';
import { decide } from '../examples/shelf.ts';

const shelf = {
  tick: 10, shelfId: 'room-1-shelf-2', roomId: 'room-1', reachMilli: 4000,
  position: { x: 5, y: -2 }, experimentCost: 3,
  candidate: null, remainingTicks: null, receipt: null,
};
const page = { key: '7·水 / β', effectId: 'water-1' };

function run(observation, actor = {}) {
  const ctx = context({ roomId: shelf.roomId, ...actor });
  ctx.world.shelf = observation;
  return decide(freeze(ctx));
}

test('shelf policy waits for arrival, scans, gathers carried cost and identifies', () => {
  assert.deepEqual(decide(freeze(context())).intents, []);
  assert.equal(run(shelf, { roomId: 'room-0' }).intents[0].roomId, shelf.roomId);
  assert.deepEqual(run(shelf, { travel: {} }).intents, []);
  assert.deepEqual(run(shelf).intents, [{
    type: 'scanShelf', shelfId: shelf.shelfId, actorId: 'p1-gatherer', priority: 60,
  }]);
  const scanned = { ...shelf, candidate: page };
  assert.equal(run(scanned, { cargo: 2 }).intents[0].type, 'gather');
  assert.equal(run(scanned, { cargo: 3 }).intents[0].type, 'identifyShelf');
});

test('original key survives copying; zero lifetime never starts a new experiment', () => {
  for (const remainingTicks of [100, 1, 0]) {
    const receipt = { tick: 9, cargoBefore: 4, cargoAfter: 1 };
    const result = run({ ...shelf, candidate: page, receipt, remainingTicks });
    assert.deepEqual(result, { intents: [], memoryPatch: { set: { 原文: page.key, remainingTicks } } });
  }
});
