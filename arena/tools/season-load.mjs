import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { launch } from './season-child.mjs';
import { check, metrics } from './season-http.mjs';

import { project, observe, effectCounts } from './season-haul.mjs';

function options() {
  const { values: v } = parseArgs({ options: {
    binary: { type: 'string' }, report: { type: 'string' },
    players: { type: 'string', default: '32' },
    scripts: { type: 'string', default: '0' },
    rounds: { type: 'string', default: '5' },
  } });
  check(v.binary && v.report, 'arguments');
  for (const key of ['players', 'scripts', 'rounds']) {
    check(/^\d+$/.test(v[key]), 'number');
    v[key] = Number(v[key]);
  }
  check(v.players >= 2 && v.players <= 256 && v.scripts <= v.players &&
    v.rounds >= 2 && v.rounds <= 180, 'range');
  return v;
}

async function batch(players, action) {
  const results = await Promise.allSettled(players.map(action));
  check(results.every(r => r.status === 'fulfilled'), 'batch');
}

const nonempty = s => typeof s === 'string' && s.length > 0;
const validTick = t => Number.isSafeInteger(t) && t >= 0;

function selectSeason({ now, nextOpen, seasons }, count) {
  check(Number.isInteger(now) && nextOpen > now && nextOpen <= now + 120, 'schedule');
  const season = seasons.filter(s => s.opensAt <= now && now < s.endsAt &&
    s.phase !== 'settled' && s.capacity - s.players >= count)
    .sort((a, b) => b.opensAt - a.opensAt)[0];
  check(season && nonempty(season.id) && season.id !== '.' && season.id !== '..' &&
    season.capacity === 256 && season.tickSeconds === 1 && validTick(season.tick) &&
    season.endsAt - season.opensAt === 600 && nextOpen - season.opensAt === 120, 'profile');
  return season;
}

function validate(state, season, p, scripted, floor, restoring = false) {
  const { player, season: s, script } = state;
  check(s.id === season.id && player.id === p.id, 'identity');
  check(s.tickSeconds === 1 && s.phase !== 'settled' && validTick(s.tick) &&
    s.tick >= p.tick, 'tickRegressionOrEnd');
  check(floor === undefined || s.tick > floor, 'noProgress');
  check(nonempty(player.home) && Number.isFinite(player.score) && Number.isFinite(player.materials) &&
    ['rooms', 'actors', 'standings', 'events'].every(key => Array.isArray(state[key])), 'shape');
  if (scripted) {
    check(nonempty(script?.sourceHash) &&
      validTick(script.publishedAtTick) && script.publishedAtTick <= s.tick, 'script');
    check(script.lastError === null, /timeout|budget exhausted/i.test(script.lastError)
      ? 'scriptTimeout' : 'scriptError');
    p.hash ??= script.sourceHash;
    check(script.sourceHash === p.hash, 'scriptChanged');
    observe(p, state, restoring);
  } else {
    check(script === null && player.plan.preset === p.plan.preset && player.plan.target === null, 'plan');
  }
  p.tick = s.tick;
}

async function run({ binary, players, scripts, rounds }, signal) {
  const stats = metrics();
  const report = {
    started: new Date().toISOString(), ok: false, players, rounds,
    teams: { scripted: scripts, preset: players - scripts },
    ticks: {}, recovered: 0, phase: 'startup',
  };
  const start = performance.now();
  const dir = await mkdtemp(join(tmpdir(), 'arena-load-'));
  let server;
  try {
    server = await launch(resolve(binary), dir, signal);
    const send = (...args) => stats.send(server, ...args);
    report.phase = 'discovery';
    const season = await send('list', 'GET', '', data => selectSeason(data, players));
    report.profile = {
      name: 'test', tickSeconds: season.tickSeconds, capacity: season.capacity,
      durationSeconds: season.endsAt - season.opensAt, intervalSeconds: 120,
    };
    const base = `/${encodeURIComponent(season.id)}`;
    const seats = Array.from({ length: players }, (_, i) => ({
      scripted: i < scripts, tick: season.tick, effects: new Set(),
      plan: { preset: ['gather', 'expand', 'defend'][i % 3], target: null },
    }));
    report.phase = 'join';
    const ids = new Set(), tokens = new Set();
    await batch(seats, p => send('join', 'POST', `${base}/join`, x => {
      check(x.seasonId === season.id && nonempty(x.playerId) && nonempty(x.token) &&
        !ids.has(x.playerId) && !tokens.has(x.token), 'seat');
      ids.add(p.id = x.playerId);
      tokens.add(p.token = x.token);
    }));
    report.phase = 'plan';
    await batch(seats, p => send('plan', 'POST', `${base}/plan`,
      x => validate(x, season, p, false), p.token, p.plan));
    report.phase = 'scripts';
    const scripted = seats.filter(p => p.scripted);
    await batch(scripted, p => send('scripts', 'POST', `${base}/scripts`,
      x => validate(x, season, p, true), p.token, project));

    function snapshot(name, group) {
      const ticks = group.map(p => p.tick);
      report.ticks[name] = { count: ticks.length, min: Math.min(...ticks), max: Math.max(...ticks) };
    }
    async function poll(name, group, requireAdvance = false) {
      report.phase = name;
      await batch(group, p => send(name, 'GET', `${base}/state`, x => {
        validate(x, season, p, p.scripted, requireAdvance ? p.floor : undefined, name === 'restore');
        if (name === 'restore') report.recovered++;
      }, p.token));
      snapshot(name, group);
    }
    async function window(name, group, count) {
      for (const p of group) p.floor = p.tick;
      for (let i = 1; i <= count; i++) {
        await sleep(1000, undefined, { signal: server.signal });
        await poll(name, group, i === count);
      }
    }
    snapshot('configured', seats);
    await window('poll', seats, rounds);
    for (const p of seats) p.floor = p.tick;
    await window('online', seats.filter((_, i) => i % 2), 2);
    await sleep(1000, undefined, { signal: server.signal });
    await poll('reconnect', seats, true);
    if (scripts) report.scriptEffects = { beforeRestart: effectCounts(scripted) };

    report.phase = 'restart';
    const restart = performance.now();
    const stopped = await server.stop();
    server = undefined;
    check(stopped, 'shutdown');
    server = await launch(resolve(binary), dir, signal);
    report.restartMs = Math.round(performance.now() - restart);
    await poll('restore', seats);
    await window('postRestart', seats, rounds);
    if (scripts) {
      report.phase = 'scriptEffects';
      report.scriptEffects.afterRestart = effectCounts(scripted);
      check(report.scriptEffects.beforeRestart.active === scripts &&
        report.scriptEffects.afterRestart.active === scripts, 'noEffect');
    }
    report.phase = 'shutdown';
    report.ok = true;
  } catch {
    report.ok = false;
  } finally {
    if (server && !await server.stop()) report.ok = false;
    await rm(dir, { recursive: true, force: true });
  }
  report.ok &&= !signal.aborted;
  if (report.ok) report.phase = 'complete';
  return { ...report, elapsedMs: Math.round(performance.now() - start), requestsMs: stats.summary() };
}

const cancel = new AbortController();
for (const event of ['SIGINT', 'SIGTERM']) process.on(event, () => cancel.abort());
try {
  const config = options();
  const report = await run(config, cancel.signal);
  await writeFile(config.report, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(report.ok ? 'PASS' : 'FAIL', report.phase);
  if (!report.ok) process.exitCode = 1;
} catch {
  console.error('Check binary, temporary storage and unused report path. Usage: --binary PATH --report NEW.json [--players 32 --scripts 0 --rounds 5]');
  process.exitCode = 2;
}
