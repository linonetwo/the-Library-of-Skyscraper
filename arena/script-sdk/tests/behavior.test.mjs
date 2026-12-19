import assert from 'node:assert/strict';
import test from 'node:test';
import { bindBehavior, decideByPriority } from '../examples/behavior.ts';
import { decide } from '../examples/priority-gather.ts';
import { context, freeze } from './fixture.mjs';

test('one harvest body accepts two thresholds and hands a full or depleted load to haul', () => {
  const ctx = context({ roomId: 'room-1', cargo: 4 });
  ctx.squad.actors.push({ ...ctx.squad.actors[0], id: 'p1-scout', role: 'scout', roomId: 'room-4' });
  assert.deepEqual(decide(freeze(ctx)).intents, [
    { type: 'gather', actorId: 'p1-gatherer', priority: 60, reason: '继续采集' },
    { type: 'move', roomId: 'room-0', actorId: 'p1-scout', priority: 40, reason: '携货返仓' },
  ]);
  assert.equal(decide(context({ cargo: 8 })).intents[0].type, 'deliver');
  const depleted = context({ roomId: 'room-1', cargo: 1 }, { 'room-1': { resources: 0 } });
  assert.equal(decide(depleted).intents[0].roomId, 'room-0');
  assert.deepEqual(decide(context({ cargo: 8, travel: { targetRoomId: 'room-0' } })).intents, []);
});

test('harvest waits for the configured cooldown without delaying a loaded return', () => {
  const ctx = context({ roomId: 'room-1', cargo: 4, actionTick: 10 });
  ctx.world.scenarioConfig = { gatherIntervalTicks: 4 };
  for (const tick of [11, 12, 13]) {
    assert.deepEqual(decide({ ...ctx, tick }).intents, [], `cooldown at tick ${tick}`);
  }
  assert.equal(decide({ ...ctx, tick: 14 }).intents[0].type, 'gather');
  ctx.world.scenarioConfig.gatherIntervalTicks = 2;
  assert.equal(decide({ ...ctx, tick: 12 }).intents[0].type, 'gather');
  ctx.squad.actors[0].cargo = 8;
  assert.equal(decide({ ...ctx, tick: 11 }).intents[0].roomId, 'room-0');
});

test('priority, role filters, holds and intent quotas settle deterministically', () => {
  const ctx = context({ id: 'z', roomId: 'room-1' });
  for (const id of ['b', 'a', 'waiting', 'down']) {
    ctx.squad.actors.push({ ...ctx.squad.actors[0], id, hp: id === 'down' ? 0 : 100 });
  }
  ctx.limits.maxIntents = 1;
  const fail = () => assert.fail('filtered or lower priority body should not run');
  const bindings = [
    bindBehavior(fail, { moduleId: 'off', enabled: false, priority: 100, config: {} }),
    bindBehavior(fail, { moduleId: 'guard', roleFilter: ['guard'], priority: 100, config: {} }),
    bindBehavior(fail, { moduleId: 'low', priority: 10, config: {} }),
    bindBehavior(({ actor }) => {
      assert.notEqual(actor.id, 'down');
      return actor.id === 'waiting' ? { type: 'hold', reason: 'wait' }
        : { type: 'action', intent: { type: 'gather' }, reason: 'mine' };
    }, { moduleId: 'first', priority: 20, config: {} }),
    bindBehavior(fail, { moduleId: 'tied', priority: 20, config: {} }),
  ];
  const result = decideByPriority(ctx, Object.freeze(bindings));
  assert.deepEqual(result, { intents: [{ type: 'gather', actorId: 'a', priority: 20, reason: 'mine' }] });
  ctx.squad.actors.reverse();
  assert.deepEqual(decideByPriority(freeze(ctx), bindings), result);
});

test('fallback and hold persist separate actor/instance snapshots, including explicit null', () => {
  const ctx = context({ id: 'one' });
  ctx.squad.actors.push({ ...ctx.squad.actors[0], id: 'two' });
  const remember = ({ actor, params, memory, tick }) => {
    const tag = [actor.id, params.type];
    assert.deepEqual(memory, tick === 10 ? null : tag);
    return { type: params.type, reason: 'remember', memory: tick === 10 ? tag : null };
  };
  const bindings = ['fallback', 'hold'].map(type =>
    bindBehavior(remember, { moduleId: type, priority: 1, config: { type } }));
  const first = decideByPriority(freeze(ctx), bindings);
  assert.equal(Object.keys(first.memoryPatch.set).length, 4);
  const next = freeze({ ...ctx, memory: first.memoryPatch.set, tick: 11 });
  assert.deepEqual(Object.values(decideByPriority(next, bindings).memoryPatch.set), [null, null, null, null]);
  assert.throws(() => decideByPriority(ctx, [...bindings, bindings[0]]), /unique moduleId/);
});
