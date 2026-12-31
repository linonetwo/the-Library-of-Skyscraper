import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { client, latency } from '../tools/season-shard-io.mjs';
import { inspect, reportBalances, scriptLog, windowAudit } from '../tools/season-shard-audit.mjs';
import { projects, strategy } from '../tools/season-shard-rules.mjs';
import { auditFrames, framesFor } from '../tools/season-shard-timeline.mjs';

test('256 seats: matched worker counts and different mixes', () => {
  for (const [shard, haul] of [['1', 48], ['2', 16]]) {
    const mix = Array.from({ length: 256 }, (_, i) => strategy(shard, i));
    assert.equal(mix.filter(r => projects[r]).length, 64);
    assert.equal(mix.filter(r => r === 'haul').length, haul);
    assert.equal(new Set(mix).size, 5);
  }
});

test('nearest rank p95; keep expected rejection, HTTP failure and redirect apart', async t => {
  const values = Array.from({ length: 100 }, (_, i) => 100 - i);
  assert.deepEqual(latency(values), { n: 100, p50: 50, p95: 95, p99: 99, max: 100 });
  let calls = 0;
  const server = createServer((req, res) => {
    calls++;
    res.writeHead(req.url === '/redirect' ? 302 : 503, { location: '/down' });
    res.end('{"error":"private-payload"}');
  });
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const c = client(server.address().port, new AbortController().signal);
  const opts = { token: 'private-seat' };
  await c.request('off', '1', 'down', '/down', { ...opts, expect: 503 });
  await assert.rejects(c.request('on', '1', 'state', '/down', opts), /http503/);
  await assert.rejects(c.request('on', '2', 'state', '/redirect', opts), /transport/);
  assert.equal(calls, 3);
  const m = c.summary();
  assert.equal(m['off/1/down'].n, 1);
  assert.equal(m['on/1/state'].p95, null);
  assert.deepEqual(m['on/1/state'].failures, { http503: 1 });
  assert.doesNotMatch(JSON.stringify(m), /private/);
});

test('one-tick timeout is a failure, even after recovery; deduplicate within a seat only', () => {
  const log = scriptLog();
  const seat = { shard: '1', index: 0, rule: 'haul' };
  const state = { script: { lastError: null }, events: [
    { tick: 300, kind: 'script', message: 'season script worker timeout' },
    { tick: 301, kind: 'script', message: '规则恢复执行' },
  ] };
  log.read('healthy', seat, state);
  log.read('restored', seat, state);
  log.read('healthy', { ...seat, shard: '2' }, state);
  assert.equal(log.summary().failed, true);
  assert.equal(log.summary().counts.timeout, 2);
  assert.equal(log.summary().counts.recovered, 2);
  const onlyCurrent = scriptLog();
  onlyCurrent.read('setup', seat, { script: { lastError: 'private' }, events: [] });
  assert.equal(onlyCurrent.summary().failed, true);
  assert.doesNotMatch(JSON.stringify(onlyCurrent.summary()), /private/);
});

function player() {
  return { id: 'p1', index: 0, rule: 'haul', shard: '1', season: 'test-1-0' };
}

function state(tick, delivered = 0) {
  return {
    season: { id: 'test-1-0', players: 1, capacity: 256, tickSeconds: 1, tick },
    player: { id: 'p1', score: delivered, home: 'h', materials: 12 + delivered },
    standings: [{ id: 'p1', score: delivered }],
    actors: ['a', 'b', 'c'].map(id =>
      ({ id, owner: 'p1', roomId: 'h', state: 'idle', hp: 100, cargo: 0 })),
    script: { sourceHash: 'published', publishedAtTick: 0, lastError: null },
    report: { delivered, controlScore: 0, defeats: 0, captures: 0 },
  };
}

test('live and final scores count completed objectives once and keep legacy reports valid', () => {
  const card = { score: 10, breakdown: { deliveries: 10, control: 0, combat: 0 } };
  assert.ok(reportBalances(card));
  const live = state(6, 10);
  const reward = { state: 'completed', rewardEventId: 'test-1-0:p1:2', scoreValue: 7 };
  live.objectives = [reward, { state: 'active', scoreValue: 10 }];
  live.player.score = live.standings[0].score = 17;
  assert.equal(inspect(player(), live, 1).score, 17);
  card.score = 17;
  card.objectives = live.objectives;
  assert.equal(reportBalances(card), false);
  card.breakdown.objective = 7;
  assert.ok(reportBalances(card));
  live.player.score = live.standings[0].score = 24;
  assert.throws(() => inspect(player(), live, 1), /score/);
  live.objectives.push(reward);
  assert.throws(() => inspect(player(), live, 1), /objectiveReward/);
});

test('catch-up is not evidence that a TS rule still acts after restart', () => {
  const seat = player(), healthy = windowAudit(1), restored = windowAudit(1);
  healthy.observe(seat, inspect(seat, state(5), 1));
  healthy.observe(seat, inspect(seat, state(6, 5), 1));
  assert.equal(healthy.summary().byRule.haul.delivered, 1);
  restored.observe(seat, inspect(seat, state(10, 10), 1));
  const idle = state(11, 10);
  idle.actors.push({ id: 'x', owner: 'p2', state: 'moving', hp: 100, cargo: 5 });
  restored.observe(seat, inspect(seat, idle, 1));
  assert.deepEqual(restored.summary().inactiveTS, [0]);
  assert.deepEqual(restored.summary().stalled, []);
});

test('a survivor frozen for three sweeps cannot pass by catching up at the end', () => {
  const seat = player(), window = windowAudit(5);
  for (const tick of [10, 10, 10, 10, 14, 15]) window.observe(seat, inspect(seat, state(tick), 1));
  assert.deepEqual(window.summary().stalled, [0]);
});

test('reject wrong owner, rolled back tick, changed version, and mismatched balances', () => {
  const seat = player();
  inspect(seat, state(5, 5), 1);
  assert.throws(() => inspect(seat, state(4, 5), 1), /regression/);
  for (const [part, field, value, reason] of [
    ['player', 'id', 'p2', /identity/],
    ['season', 'id', 'test-2-0', /season/],
    ['script', 'publishedAtTick', 1, /version/],
    ['script', 'sourceHash', 'other', /version/],
    ['player', 'materials', 17, /materials/],
  ]) {
    const wrong = state(6, 10);
    wrong[part][field] = value;
    assert.throws(() => inspect(seat, wrong, 1), reason);
  }
  const changed = state(5, 5);
  changed.actors[0].cargo = 5;
  assert.throws(() => inspect(seat, changed, 1), /sameTick/);
});

test('timeline pages use action ticks, reject even a single missing frame', async () => {
  const seat = player(), calls = [];
  const page = async (end, limit) => {
    calls.push([end, limit]);
    return { playerId: seat.id, seasonId: seat.season,
      frames: Array.from({ length: limit }, (_, i) => ({ tick: end - limit + i })) };
  };
  const frames = await framesFor(seat, 285, 315, page);
  assert.deepEqual(calls, [[315, 24], [291, 6]]);
  assert.equal(frames[15].tick, 300);
  await assert.rejects(framesFor(seat, 299, 302, async (...args) => {
    const result = await page(...args);
    result.frames.splice(1, 1);
    return result;
  }), /timelineGap/);
});

test('timeline counts only applied actions, and preserves failures without payloads', () => {
  const seat = player();
  const before = inspect(seat, state(4), 1);
  const after = inspect(seat, state(6), 1);
  const frame = {
    tick: 4, scoreBefore: 0, scoreAfter: 0, scoreDelta: 0,
    source: { kind: 'script', sourceHash: 'published', publishedAtTick: 0 },
    actors: [
      { actorId: 'a', before: { cargo: 0 }, after: { cargo: 5 }, intent: { type: 'gather' } },
      { actorId: 'b', blockedReason: 'noResources', intent: { type: 'gather' } },
      { actorId: 'c', intent: { type: 'wait' } },
    ],
  };
  const summary = { byRule: {}, failures: [], inactiveTS: [] };
  auditFrames(summary, seat, [frame, { ...frame, tick: 5, failure: 'timeout private' }], before, after);
  assert.deepEqual(summary.byRule.haul.intents.gather, { selected: 2, blocked: 1, effective: 1 });
  assert.deepEqual(summary.failures, [{ tick: 5, kind: 'timeout', index: 0 }]);
  assert.doesNotMatch(JSON.stringify(summary), /private/);
});
