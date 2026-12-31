import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { auditBoard, auditState, cyclePassed, scriptMonitor, summarize } from './season-cycle-audit.mjs';
import { projects } from './season-cycle-rules.mjs';
import { metrics } from './season-http.mjs';

const roster = new Set(['a', 'b', 'c']);
const season = { id: 's', opensAt: 120, endsAt: 720, tickSeconds: 1, players: 3, capacity: 256 };
const plan = { preset: 'expand', target: null };
const seat = () => ({ id: 'a', home: 'h', plan, strategy: 'expand', phases: new Set(), tick: 0 });

function frame(tick = 600, phase = 'settled') {
  const report = { delivered: 24, captures: 2, defeats: 3, controlScore: 16 };
  return {
    season: { ...season, tick, phase },
    player: { id: 'a', home: 'h', plan, score: 55, materials: 16 },
    standings: [
      { id: 'a', score: 55, rank: 1 },
      { id: 'b', score: 55, rank: 1 },
      { id: 'c', score: 4, rank: 3 },
    ],
    actors: ['x', 'y', 'z'].map(id => ({ id, owner: 'a', roomId: 'r', state: 'moving' })),
    script: null, report, result: tick === 600 ? { rank: 1, score: 55, report: { ...report } } : null,
  };
}

test('one missed worker timeout fails the cycle even after recovery and successful polls', () => {
  const report = { stage: 'complete', issues: {}, requestsMs: { resume: { failed: 0 } } };
  const monitor = scriptMonitor(report);
  const p = { ...seat(), seat: 3, strategy: 'frontier', hash: 'abc', published: 1 };
  const x = frame(303, 'expansion');
  x.script = { sourceHash: 'abc', publishedAtTick: 1, lastError: null };
  x.events = [
    { tick: 300, kind: 'script', message: 'season script worker timeout' },
    { tick: 301, kind: 'script', message: '规则恢复执行' },
  ];
  assert.equal(cyclePassed(report), true);
  auditState(x, p, season, roster, monitor, 'resume');
  x.season.tick++;
  auditState(x, p, season, roster, monitor, 'state');
  assert.equal(cyclePassed(report), false);
  assert.deepEqual(report.issues, { workerTimeout: 1 });
  assert.deepEqual(report.scriptEvents, [
    { seat: 3, strategy: 'frontier', tick: 300, type: 'workerTimeout', observed: 303, source: 'resume' },
    { seat: 3, strategy: 'frontier', tick: 301, type: 'recovered', observed: 303, source: 'resume' },
  ]);
});

test('events are scoped by seat and publication, without logging raw messages', () => {
  const report = { issues: {} };
  const monitor = scriptMonitor(report);
  const x = { season: { tick: 20 }, events: [
    { tick: 2, kind: 'script', message: 'old timeout' },
    { tick: 4, kind: 'plan', message: 'not a script' },
    { tick: 5, kind: 'script', message: 'season script worker startup timeout' },
    { tick: 6, kind: 'script', message: 'private error text' },
  ] };
  for (const seat of [1, 2]) monitor(x, { seat, strategy: 'haul', published: 5 }, 'reconnect');
  assert.deepEqual(report.issues, { startupTimeout: 2, scriptError: 2 });
  assert.doesNotMatch(JSON.stringify(report), /private error text/);
});

test('board requires tied competition ranks, descending scores and exact roster', () => {
  const { standings } = frame();
  auditBoard(standings, roster);
  for (const change of [{ rank: 2 }, { score: 56 }, { id: 'b' }, { id: 'other' }]) {
    const board = structuredClone(standings);
    Object.assign(board[2], change);
    assert.throws(() => auditBoard(board, roster));
  }
  assert.throws(() => auditBoard(standings.slice(0, 2), roster));
});

test('phase boundaries and final report remain consistent through readback', () => {
  const p = seat();
  for (const [tick, phase] of [[0, 'opening'], [199, 'opening'], [200, 'expansion'],
    [399, 'expansion'], [400, 'conflict'], [599, 'conflict'], [600, 'settled']]) {
    auditState(frame(tick, phase), p, season, roster);
  }
  assert.equal(p.phases.size, 4);
  auditState(frame(), p, season, roster);
  const final = frame();
  final.actors[0].roomId = 'changed';
  assert.throws(() => auditState(final, p, season, roster), /finalChanged/);
  const { expand } = summarize([p]);
  assert.deepEqual(expand.mean, {
    delivered: 24, captures: 2, defeats: 3, controlScore: 16, objective: 0, spent: 20, score: 55, materials: 16,
  });
  assert.equal(expand.bestRank, 1);
});

test('only completed objectives count once, including final decision ticks and custom rewards', () => {
  const x = frame();
  x.objectives = [
    { phase: 'opening', state: 'completed', progress: 1, progressRequired: 1, scoreValue: 7,
      completedAtTick: 199, startsAtTick: 0, expiresAtTick: 200, rewardEventId: 'a:2' },
    { phase: 'expansion', state: 'expired', scoreValue: 10, completedAtTick: null, rewardEventId: null },
    { phase: 'conflict', state: 'completed', progress: 50, progressRequired: 50, scoreValue: 15,
      completedAtTick: 599, startsAtTick: 400, expiresAtTick: 600, rewardEventId: 'a:39' },
  ];
  assert.throws(() => auditState(x, seat(), season, roster), /score/);
  x.player.score = x.standings[0].score = x.result.score = 77;
  x.standings[1].rank = 2;
  const p = seat();
  auditState(x, p, season, roster);
  auditState(x, p, season, roster);
  assert.equal(summarize([p]).expand.total.objective, 22);
  for (const patch of [{ rewardEventId: 'a:2' }, { completedAtTick: 600 }, { progress: 49 }]) {
    const bad = structuredClone(x);
    Object.assign(bad.objectives[2], patch);
    assert.throws(() => auditState(bad, seat(), season, roster), /objectiveReward/);
  }
  assert.throws(() => auditState({ ...frame(), objectives: [] }, p, season, roster), /score/);
});

test('rejects invalid accounting, premature settlement and regressions', () => {
  for (const [mutate, reason] of [
    [x => x.report.defeats++, /score/],
    [x => x.player.materials = 37, /spend/],
    [x => x.result.report.captures++, /result/],
    [x => x.result.rank++, /result/],
    [x => x.season.tick--, /phaseOrTick/],
  ]) {
    const x = frame();
    mutate(x);
    assert.throws(() => auditState(x, seat(), season, roster), reason);
  }
  const p = seat();
  auditState(frame(400, 'conflict'), p, season, roster);
  assert.throws(() => auditState(frame(399, 'expansion'), p, season, roster), /phaseOrTick/);
  const early = frame(410, 'conflict');
  early.result = frame().result;
  assert.throws(() => auditState(early, p, season, roster), /earlyResult/);
});

test('read-only probes require the precise status, not just any failure', async t => {
  const dummy = createServer((req, res) => {
    res.writeHead(Number(req.url.split('/').at(-1)));
    res.end('{"error":"fixture"}');
  });
  dummy.listen(0, '127.0.0.1');
  await once(dummy, 'listening');
  t.after(() => dummy.close());
  const target = { port: dummy.address().port, signal: new AbortController().signal };
  const stats = metrics();
  const send = status => stats.send(target, 'closed', 'POST', `/${status}`, x => x, undefined, {}, 409);
  await send(409);
  for (const code of [200, 401, 500]) await assert.rejects(send(code));
  assert.deepEqual(stats.summary().closed.failures, { http200: 1, http401: 1, http500: 1 });
});

const { ARENA_SCRIPT_TOOLCHAIN: cli, ARENA_SCRIPT_RUNNER: runner } = process.env;
test('real runner: divergent destinations, combat and claims', { skip: !cli || !runner }, () => {
  const rooms = [
    { id: 'h', kind: 'base', q: 2, r: 0, resources: 0 },
    { id: 's', kind: 'shelf', q: 2, r: 1, resources: 0 },
    { id: 'c', kind: 'core', q: 0, r: 0, resources: 0 },
    { id: 'r', kind: 'resource', q: 3, r: 0, resources: 40 },
  ];
  const invoke = (file, args, data) => JSON.parse(execFileSync(file, args, {
    input: JSON.stringify(data) + '\n', timeout: 30000, stdio: 'pipe',
  }));
  for (const [strategy, target] of [['haul', 'r'], ['assault', 'c'], ['frontier', 's']]) {
    const { diagnostics, bundle } = invoke(process.execPath, [cli], projects[strategy]);
    assert.deepEqual(diagnostics, []);
    function decide(roomId, enemy = false) {
      const a = { id: 'x', owner: 'a', roomId, hp: 100, cargo: 0 };
      const actors = enemy ? [a, { ...a, id: 'y', owner: 'b' }] : [a];
      const context = {
        tick: 404, player: { id: 'a', home: 'h' }, squad: { actors: [a] }, world: { rooms, actors },
      };
      const { decision } = invoke(runner, [], { bundle, context });
      assert.equal(decision.intents.length, 1);
      return decision.intents[0];
    }
    assert.equal(decide('h').roomId, target);
    if (strategy === 'haul') {
      assert.equal(decide(target).type, 'gather');
    } else {
      assert.equal(decide(target).type, 'claim');
      const attack = decide(target, true);
      assert.equal(attack.type, 'attack');
      assert.equal(attack.targetId, 'y');
    }
  }
});
