import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { gateway } from '../gateway/server.mjs';
import { shardFor } from '../gateway/directory.mjs';
import { check, Check, client, digest, launch, latency } from './season-shard-io.mjs';
import { inspect, scriptLog, windowAudit } from './season-shard-audit.mjs';
import { projects, strategy } from './season-shard-rules.mjs';
import { auditFrames, framesFor } from './season-shard-timeline.mjs';

const root = '/api/seasons';
const shards = ['1', '2'];
const concurrency = 12; // per node; never let a slow peer occupy all slots

// Drain both queues before stopping a child or making a new measurement.
async function drain(tasks) {
  const results = await Promise.allSettled(tasks);
  const failed = results.find(r => r.status === 'rejected');
  if (failed) throw failed.reason;
}

async function batch(seats, work) {
  const queue = seats.values();
  await drain(Array.from({ length: concurrency }, async () => {
    for (const seat of queue) await work(seat);
  }));
}

async function main() {
  const { values } = parseArgs({ options: {
    binary: { type: 'string' }, players: { type: 'string', default: '64' },
    rounds: { type: 'string', default: '10' },
    timeline: { type: 'boolean', default: false },
  } });
  const { binary } = values;
  const players = Number(values.players), rounds = Number(values.rounds);
  const { TMPDIR, ARENA_SCRIPT_TOOLCHAIN: cli, ARENA_SCRIPT_RUNNER: runner } = process.env;
  check(process.env.NODE_USE_ENV_PROXY !== '1' && !process.execArgv.includes('--use-env-proxy') &&
    !process.env.NODE_OPTIONS?.includes('--use-env-proxy'), 'disableEnvProxy');
  check([binary, TMPDIR, cli, runner].every(p => p && isAbsolute(p)), 'absolutePathsRequired');
  check(Number.isInteger(players) && players >= 16 && players <= 256, 'players:16..256');
  check(Number.isInteger(rounds) && rounds >= 5 && rounds <= 60, 'rounds:5..60');
  const dir = await mkdtemp(join(TMPDIR, 'season-shards-'));
  const output = join(dir, 'report.json');
  console.log(output);
  const report = { started: new Date().toISOString(), players, capacity: 256, rounds, concurrency,
    timeline: values.timeline, node: process.version,
    binarySHA256: await digest(binary), runnerSHA256: await digest(runner),
    windows: {}, failures: [] };
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(420000)]);
  for (const name of ['SIGINT', 'SIGTERM']) process.once(name, () => controller.abort());
  const nodes = new Map(), children = new Map();
  const entry = gateway(nodes);
  const scripts = scriptLog();
  async function start(shard) {
    const data = join(dir, shard);
    await mkdir(data, { recursive: true });
    // The deployed gateway has static upstreams. Restart on the original port.
    const url = nodes.get(shard);
    const proc = await launch(binary, shard, data, signal, url && new URL(url).port);
    children.set(shard, proc);
    if (!url) nodes.set(shard, proc.url);
  }
  async function stop(shard) {
    const proc = children.get(shard);
    if (!proc) return;
    children.delete(shard);
    check(await proc.stop(), `shutdown:${shard}`);
  }
  let http;
  try {
    await drain(shards.map(start));
    entry.listen(0, '127.0.0.1');
    await once(entry, 'listening');
    http = client(entry.address().port, signal);
    await exercise({ players, rounds, signal, request: http.request, scripts, report, stop, start });
  } catch (e) {
    report.failures.push(e instanceof Check ? e.message : signal.aborted ? 'aborted' : 'unexpected');
  } finally {
    entry.close();
    entry.closeAllConnections();
    await drain(shards.map(async shard => {
      try { await stop(shard); }
      catch { report.failures.push(`shutdown:${shard}`); }
    }));
    report.scripts = scripts.summary();
    if (report.scripts.failed) report.failures.push('scriptErrors');
    report.httpMs = http?.summary();
    report.ended = new Date().toISOString();
    report.ok = !report.failures.length;
    await writeFile(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    for (const shard of shards) await rm(join(dir, shard), { recursive: true, force: true });
    console.log(JSON.stringify({ ok: report.ok, failures: report.failures, scripts: report.scripts.counts }));
    if (!report.ok) process.exitCode = 1;
  }
}

if (import.meta.main) main().catch(e => {
  console.error(e instanceof Check ? e.message : 'check binary, runner, toolchain and TMPDIR');
  process.exitCode = 1;
});

async function exercise({ players, rounds, signal, request, scripts, report, stop, start }) {
  const seasons = {}, seats = {};
  const both = work => drain(shards.map(work));
  const api = (stage, shard, op, options, route = op) =>
    request(stage, shard, op, `${root}/${seasons[shard]}/${route}`, options);
  function capture(stage, seat, state) {
    scripts.read(stage, seat, state);
    try { return inspect(seat, state, players); }
    catch (e) {
      if (!(e instanceof Check)) throw e;
      throw new Check(`${stage}/${seat.shard}/${seat.index}:${e.message}`);
    }
  }
  async function directory(stage, up = shards) {
    const list = await request(stage, 'entry', 'directory', root);
    const ready = await request(stage, 'entry', 'ready', '/readyz');
    for (const count of [ready, list.shards]) {
      check(count.total === 2 && count.available === up.length, `availability:${stage}`);
    }
    check(list.seasons.every(s => up.includes(shardFor(s.id))), `offlineListed:${stage}`);
    const pinned = {};
    for (const shard of up) {
      const current = list.seasons.find(s => seasons[shard] ? s.id === seasons[shard]
        : shardFor(s.id) === shard && s.admission === 'open');
      check(current && current.capacity === 256 && current.tickSeconds === 1 &&
        current.endsAt - current.opensAt === 600, `directory:${stage}:${shard}`);
      check(current.players === (seasons[shard] ? players : 0), `occupancy:${stage}:${shard}`);
      seasons[shard] = current.id;
      pinned[shard] = current;
    }
    return pinned;
  }
  async function configure(stage, seat) {
    const { shard, rule, token } = seat;
    const data = projects[rule] ?? { preset: rule, target: null };
    const state = await api(stage, shard, projects[rule] ? 'scripts' : 'plan', { token, data });
    capture(stage, seat, state);
  }
  async function isolation(stage) {
    await both(async shard => {
      const peer = shard === '1' ? '2' : '1';
      await api(stage, shard, 'wrongShard', { token: seats[peer][0].token, expect: 401 }, 'state');
      if (players === 256) {
        const reply = await api(stage, shard, 'overflow', { data: {}, expect: 409 }, 'join');
        check(reply.admission === 'full', `capacity:${shard}`);
      }
    });
  }
  const rooms = await directory('discover');
  check(rooms[1].opensAt === rooms[2].opensAt && rooms[1].id !== rooms[2].id, 'roomPair');
  report.seasons = seasons;
  await both(async shard => {
    seats[shard] = Array.from({ length: players }, (_, index) =>
      ({ index, shard, rule: strategy(shard, index), season: seasons[shard] }));
    await batch(seats[shard], async seat => {
      const { seasonId, playerId, token } = await api('setup', shard, 'join', { data: {} });
      check(seasonId === seat.season && playerId && token, `join:${shard}`);
      Object.assign(seat, { token, id: playerId });
    });
    check(new Set(seats[shard].map(s => s.id)).size === players, `duplicate:${shard}`);
  });
  check(new Set(Object.values(seats).flat().map(s => s.token)).size === players * 2, 'duplicateSeat');
  await isolation('setup');
  for (const scripted of [false, true]) {
    await both(shard => batch(seats[shard].filter(s => Boolean(projects[s.rule]) === scripted),
      seat => configure('setup', seat)));
  }
  async function poll(stage, shard, audit) {
    await batch(seats[shard], async seat => {
      const state = await api(stage, shard, 'state', { token: seat.token });
      const frame = capture(stage, seat, state);
      audit?.observe(seat, frame);
    });
    const ticks = seats[shard].map(s => s.previous.tick);
    return [Math.min(...ticks), Math.max(...ticks)];
  }
  async function window(stage, up = shards) {
    console.log(stage);
    const audits = {}, ticks = {}, durations = {}, starts = new Map();
    for (const shard of up) {
      audits[shard] = windowAudit(rounds);
      ticks[shard] = [];
      durations[shard] = [];
    }
    for (let i = 0; i <= rounds; i++) {
      const t = performance.now();
      await drain(up.map(async shard => {
        ticks[shard].push(await poll(stage, shard, audits[shard]));
        if (i === 0) for (const seat of seats[shard]) starts.set(seat, seat.previous);
        durations[shard].push(performance.now() - t);
      }));
      if (i < rounds) await sleep(Math.max(0, 1000 - (performance.now() - t)), null, { signal });
    }
    for (const shard of up) {
      const result = audits[shard].summary();
      const id = `${stage}/${shard}`;
      report.windows[id] = { ...result, ticks: ticks[shard], sweepMs: latency(durations[shard]) };
      if (result.stalled.length || result.checked !== players) report.failures.push(`${id}:progress`);
      if (!report.timeline && result.inactiveTS.length) report.failures.push(`${id}:inactiveTS`);
    }
    if (!report.timeline) return;
    await drain(up.map(async shard => {
      const id = `${stage}/${shard}`;
      const summary = report.windows[id].timeline = { byRule: {}, failures: [], inactiveTS: [] };
      await batch(seats[shard], async seat => {
        const start = starts.get(seat);
        const frames = await framesFor(seat, start.tick, seat.previous.tick, (end, limit) =>
          api(stage, shard, 'timeline', { token: seat.token }, `timeline?beforeTick=${end}&limit=${limit}`));
        auditFrames(summary, seat, frames, start, seat.previous);
      });
      if (summary.failures.length) report.failures.push(`${id}:failedTurns`);
      if (summary.inactiveTS.length) report.failures.push(`${id}:inactiveTS`);
    }));
  }
  await window('healthy');
  await stop('1');
  await directory('offline', ['2']);
  await api('offline', '1', 'stateDown', { token: seats[1][0].token, expect: 503 }, 'state');
  await api('offline', '1', 'joinDown', { data: {}, expect: 503 }, 'join');
  const changed = seats[2].find(s => s.rule === 'expand');
  changed.rule = 'defend';
  await configure('offline', changed);
  await window('offline', ['2']);
  await directory('offline', ['2']);
  console.log('recovery');
  const t = performance.now();
  let ready = false;
  const recovery = report.recovery = { fixedUpstream: true, survivorTicks: [], directoryTicks: [] };
  await drain([
    (async () => {
      try {
        await start('1');
        recovery.startMs = Math.round(performance.now() - t);
        for (;;) {
          const current = await directory('recovery');
          const [a, b] = [current[1], current[2]];
          recovery.directoryTicks.push([a.tick, b.tick]);
          if (a.admission !== 'recovering' && Math.abs(a.tick - b.tick) <= 1) break;
          check(performance.now() - t < 60000, 'catchUp');
          await sleep(250, null, { signal });
        }
        recovery.catchUpMs = Math.round(performance.now() - t);
      } finally { ready = true; }
    })(),
    (async () => {
      do {
        recovery.survivorTicks.push(await poll('recovery', '2'));
        if (!ready) await sleep(500, null, { signal });
      } while (!ready);
    })(),
  ]);
  await isolation('recovery');
  await both(async shard => {
    await poll('verify', shard);
    await batch(seats[shard].filter(s => projects[s.rule]), async seat => {
      const project = await api('verify', shard, 'project', { token: seat.token }, 'scripts');
      check(isDeepStrictEqual(project, projects[seat.rule]), `project:${shard}:${seat.index}`);
    });
  });
  recovery.verified = 2 * players;
  await window('restored');
  const end = await directory('end');
  check(Math.abs(end[1].tick - end[2].tick) <= 1, 'endLag');
  await both(shard => batch(seats[shard], async seat => {
    const card = await api('end', shard, 'report', { token: seat.token });
    const { breakdown, playerId, season, score, report: totals } = card;
    check(season.id === seat.season && playerId === seat.id && season.tick >= seat.previous.tick &&
      totals.delivered >= seat.previous.report.delivered &&
      score === breakdown.deliveries + breakdown.control + breakdown.combat, `report:${shard}`);
  }));
}
