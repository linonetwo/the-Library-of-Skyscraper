import assert from 'node:assert/strict';
import test from 'node:test';
import { decide } from '../examples/season-team/main.ts';
import { context, freeze } from './fixture.mjs';

function season() {
  const ctx = context({ id: 'a', cargoCapacity: 10 }, {
    'room-0': { owner: 'p1', tower: 0 },
    'room-2': { kind: 'shelf', tower: 0 },
    'room-3': { kind: 'core' },
  });
  ctx.player.home = 'room-0';
  ctx.player.phase = 'expansion';
  const [gatherer] = ctx.squad.actors;
  const guard = { ...gatherer, role: 'guard', id: 'b' };
  const scout = { ...gatherer, role: 'scout', id: 'c' };
  ctx.squad.actors = [scout, guard, gatherer];
  ctx.world.actors = [...ctx.squad.actors];
  const [base, mine, shelf, core] = ctx.world.rooms;
  return { ctx, gatherer, guard, scout, base, mine, shelf, core };
}

const action = (ctx, actor) => decide(ctx).intents.find(i => i.actorId === actor.id);

test('roles coordinate despite squad order, respect the intent limit and never mutate the view', () => {
  const { ctx, mine, shelf } = season();
  const result = decide(freeze(ctx));
  assert.deepEqual(result.intents.map(i => [i.actorId, i.type, i.roomId]), [
    ['a', 'move', mine.id], ['b', 'build', ctx.player.home], ['c', 'move', shelf.id],
  ]);
  assert.deepEqual(decide({ ...ctx, limits: { maxIntents: 1 } }).intents, result.intents.slice(0, 1));
});

test('gatherer unloads partial cargo even at low HP; guard repairs and responds to attacks', () => {
  const { ctx, base, mine, gatherer, guard } = season();
  gatherer.roomId = mine.id;
  assert.equal(action(ctx, gatherer).type, 'gather');
  gatherer.cargo = 4;
  mine.resources = 0;
  assert.equal(action(ctx, gatherer).roomId, base.id);
  gatherer.roomId = base.id;
  gatherer.hp = 10;
  assert.equal(action(ctx, gatherer).type, 'deliver');
  base.tower = 75;
  assert.equal(action(ctx, guard).type, 'repair');
  ctx.world.actors.push({ ...guard, owner: 'p2', id: 'invader' });
  guard.roomId = mine.id;
  assert.equal(action(ctx, guard).roomId, base.id);
  guard.roomId = base.id;
  assert.equal(action(ctx, guard).targetId, 'invader');
});

test('scout holds until a tower takes over, avoids reserved stock and studies instead of acting twice', () => {
  const { ctx, guard, gatherer, scout, base, mine, shelf } = season();
  base.tower = 100;
  scout.roomId = shelf.id;
  assert.equal(action(ctx, scout).type, 'claim');
  shelf.owner = ctx.player.id;
  const cost = { supplies: 1, compute: 1, memeFlow: 1, cargo: 5 };
  ctx.world.economy = { ...cost, costs: { catalog: null, logistics: cost, combat: null } };
  assert.equal(action(ctx, scout), undefined);
  assert.equal(action(ctx, guard).roomId, shelf.id);
  guard.roomId = shelf.id;
  assert.equal(action(ctx, guard).type, 'build');
  shelf.tower = 100;
  gatherer.roomId = mine.id;
  assert.equal(action(ctx, scout).roomId, 'room-4');
  scout.cargo = 5;
  assert.deepEqual(decide(ctx).study, { actorId: scout.id, roomId: shelf.id, tech: 'logistics' });
  assert.equal(action(ctx, scout), undefined);
  ctx.world.economy.compute = 0;
  assert.equal(decide(ctx).study, undefined);
  assert.equal(action(ctx, scout).roomId, base.id);
});

test('core is only a target in conflict; absent and downed members have no orders', () => {
  const { ctx, scout, guard, core } = season();
  ctx.squad.actors = [scout, guard];
  guard.hp = 0;
  assert.notEqual(action(ctx, scout).roomId, core.id);
  ctx.player.phase = 'conflict';
  assert.equal(action(ctx, scout).roomId, core.id);
  scout.roomId = core.id;
  assert.deepEqual(decide(ctx).intents.map(i => i.type), ['claim']);
});
