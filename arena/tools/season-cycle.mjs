import { createHash } from 'node:crypto';
import { mkdtemp, open, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { isDeepStrictEqual as equal, parseArgs } from 'node:util';
import { launch } from './season-child.mjs';
import { check, metrics } from './season-http.mjs';
import { projects, strategies } from './season-cycle-rules.mjs';
import { auditCard, auditState, cyclePassed, scriptMonitor, summarize } from './season-cycle-audit.mjs';
import { cycleClock, nextOpening } from './season-cycle-clock.mjs';

const cancel = new AbortController();
for (const event of ['SIGINT', 'SIGTERM']) process.on(event, () => cancel.abort());
const nonempty = s => typeof s === 'string' && s.length > 0;
const expectedError = x => check(nonempty(x.error), 'errorShape');

async function cycle(binary, count, report) {
  const { profile, clock } = report;
  const tickMs = clock.tickSeconds * 1000;
  const dir = await mkdtemp(join(tmpdir(), 'arena-cycle-'));
  const stats = metrics();
  const monitor = scriptMonitor(report);
  const signal = cancel.signal;
  const roster = new Set(), tokens = new Set();
  const seats = Array.from({ length: count }, () => ({ phases: new Set() }));
  let server;
  const send = (...args) => stats.send(server, ...args);
  const wait = ms => sleep(Math.max(0, ms), undefined, { signal: server?.signal ?? signal });
  const stage = name => {
    report.stage = name;
    console.log(new Date().toISOString(), name);
  };
  function issue(key) {
    report.issues[key] = (report.issues[key] ?? 0) + 1;
  }
  async function batch(group, action, required = false) {
    const results = await Promise.allSettled(group.map(action));
    const failed = results.filter(r => r.status === 'rejected').length;
    if (required) check(!failed, 'setup');
    return group.length - failed;
  }

  try {
    const opens = nextOpening(clock, Date.now());
    stage('waitingForOpen');
    report.opensAt = opens;
    console.log('profile', profile, 'opens', new Date(opens * 1000).toISOString());
    await wait(opens * 1000 - Date.now() + 10);
    stage('opening');
    server = await launch(binary, dir, signal, profile);
    const discover = start => send('list', 'GET', '', ({ seasons, nextOpen, now }) => {
      const s = seasons.find(x => x.opensAt === start);
      check(s && s.id === `${profile}-${start}` && s.endsAt === start + clock.durationSeconds &&
        s.tickSeconds === clock.tickSeconds && s.capacity === 256 && s.phase === 'opening' &&
        now >= start && nextOpen === start + clock.intervalSeconds && s.players === 0, 'schedule');
      return s;
    });
    const season = await discover(opens);
    report.firstTick = season.tick;
    if (season.tick !== 0) issue('missedStart');
    const base = `/${encodeURIComponent(season.id)}`;
    await batch(seats, p => send('join', 'POST', `${base}/join`, x => {
      check(x.seasonId === season.id && nonempty(x.playerId) && !roster.has(x.playerId) &&
        nonempty(x.token) && !tokens.has(x.token), 'duplicateOrInvalid');
      roster.add(p.id = x.playerId);
      tokens.add(p.token = x.token);
    }), true);
    // Rotate the starting strategy by block to distribute the six spawn directions.
    seats.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
    await batch(seats, (p, i) => {
      p.seat = i;
      p.strategy = strategies[(i + Math.floor(i / strategies.length)) % strategies.length];
      p.project = projects[p.strategy];
      p.plan = { preset: p.project ? 'defend' : p.strategy, target: null };
      p.tick = 0;
      return send('plan', 'POST', `${base}/plan`, x => {
        p.home = x.player.home;
        auditState(x, p, season, roster, monitor, 'plan');
      }, p.token, p.plan);
    }, true);
    const scripted = seats.filter(p => p.project);
    report.teams = { scripted: scripted.length, preset: count - scripted.length };
    await batch(scripted, p => send('publish', 'POST', `${base}/scripts`, x => {
      p.hash = x.script?.sourceHash;
      p.published = x.script?.publishedAtTick;
      check(nonempty(p.hash) && Number.isInteger(p.published) && p.published <= x.season.tick, 'publish');
      auditState(x, p, season, roster, monitor, 'publish');
    }, p.token, p.project), true);
    report.distinctScripts = new Set(scripted.map(p => p.hash)).size;
    check(report.distinctScripts === 3, 'scripts');
    report.configuredTick = Math.max(...seats.map(p => p.tick));
    const poll = (group, kind) => batch(group, p => send(kind, 'GET', `${base}/state`,
      x => auditState(x, p, season, roster, monitor, kind), p.token));
    const low = () => Math.min(...seats.map(p => p.tick));
    const high = () => Math.max(...seats.map(p => p.tick));
    const away = seats.filter((_, i) => i % 4 === 0);
    const online = seats.filter(p => !away.includes(p));
    let offline = false, logAt = 0, last = -1;
    stage('poll');
    while (low() < clock.ticks && Date.now() < (season.endsAt + 60) * 1000) {
      const start = Date.now();
      const current = offline ? online : seats;
      const success = await poll(current, 'state');
      server.signal.throwIfAborted();
      const tick = high();
      if (tick >= logAt) {
        console.log('tick', tick, 'checked', success, 'of', current.length);
        logAt += 30;
      }
      if (tick === last) report.repeatRounds++;
      last = tick;
      if (tick >= clock.disconnectAt && !report.disconnect) {
        report.disconnect = { count: away.length, from: tick };
        offline = true;
      }
      if (tick >= clock.reconnectAt && offline) {
        offline = false;
        const n = await poll(away, 'reconnect');
        report.disconnect.to = Math.min(...away.map(p => p.tick));
        report.disconnect.restored = n;
        if (n !== away.length || report.disconnect.to <= report.disconnect.from) issue('reconnect');
      }
      if (tick >= clock.nextAt && !report.next) {
        stage('nextSeason');
        const next = await discover(opens + clock.intervalSeconds);
        const path = `/${encodeURIComponent(next.id)}`;
        const visitor = await send('nextJoin', 'POST', `${path}/join`, x => {
          check(x.seasonId === next.id && next.id !== season.id && nonempty(x.playerId) &&
            nonempty(x.token) && !tokens.has(x.token), 'nextSeat');
          return x;
        });
        const nextTick = await send('nextState', 'GET', `${path}/state`, x => {
          check(x.season.id === next.id && x.player.id === visitor.playerId, 'nextIdentity');
          return x.season.tick;
        }, visitor.token);
        report.next = { opensAt: next.opensAt, tick: nextTick };
        await send('crossSeason401', 'GET', `${path}/state`, expectedError, seats[0].token, undefined, 401);
        stage('poll');
      }
      if (tick >= clock.restartAt && !report.restart) {
        stage('restart');
        const before = low();
        const at = Date.now();
        check(await server.stop(), 'graceful');
        server = await launch(binary, dir, signal, profile);
        const restored = await poll(seats, 'restore');
        const after = low();
        report.restart = { before, restored, after, elapsedMs: Date.now() - at };
        const floor = seats.map(p => p.tick);
        await wait(2 * tickMs + 100);
        const resumed = await poll(seats, 'resume');
        report.restart.resumed = resumed;
        report.restart.continued = low();
        if (restored !== count || resumed !== count ||
          seats.some((p, i) => p.tick <= floor[i])) issue('restart');
        stage('poll');
      }
      if (low() < clock.ticks) await wait(start + tickMs - Date.now());
    }

    stage('settlement');
    if (low() !== clock.ticks) issue('settlementTimeout');
    report.phases = Object.fromEntries(['opening', 'expansion', 'conflict', 'settled']
      .map(phase => [phase, seats.filter(p => p.phases.has(phase)).length]));
    if (Object.values(report.phases).some(n => n !== count)) issue('phaseCoverage');
    if (!report.next || !report.restart || !report.disconnect?.restored) issue('coverage');
    if (!seats.every(p => p.final && equal(p.final.standings, seats[0].final.standings))) issue('finalBoard');
    report.strategies = summarize(seats);
    if (!seats.some(p => p.moved && p.attacked) || !seats.some(p => p.report.defeats) ||
      !seats.some(p => p.report.captures)) issue('competition');
    report.results = seats.filter(p => p.final).map(p => ({
      strategy: p.strategy, rank: p.final.result.rank, score: p.final.result.score,
      ...p.report, objective: p.objective, spent: p.spent, materials: p.final.player.materials,
      receipts: p.receipts,
    })).sort((a, b) => a.rank - b.rank);
    if (low() === clock.ticks) {
      stage('reports');
      report.verifiedReports = await batch(seats, p => send('report', 'GET', `${base}/report`,
        card => auditCard(card, p), p.token));
      if (report.verifiedReports !== count) issue('reports');
      stage('readOnly');
      const probe = scripted[0];
      report.rejected = await batch([
        ['join', undefined, undefined],
        ['plan', probe.token, { preset: 'expand', target: null }],
        ['scripts', probe.token, projects.haul],
      ], ([op, token, body]) => send(`${op}409`, 'POST', `${base}/${op}`, expectedError, token, body, 409));
      await wait(tickMs + 100);
      report.unchanged = await poll(seats, 'frozen');
      if (report.rejected !== 3 || report.unchanged !== count) issue('readOnly');
    }
    stage('complete');
  } catch {
    issue(signal.aborted ? 'interrupted' : 'aborted');
  } finally {
    if (server && !await server.stop()) issue('shutdown');
    report.requestsMs = stats.summary();
    await rm(dir, { recursive: true, force: true });
  }
}

try {
  const { values } = parseArgs({ options: {
    binary: { type: 'string' }, report: { type: 'string' },
    profile: { type: 'string', default: 'test' },
    players: { type: 'string', default: '72' },
  } });
  const count = Number(values.players);
  const { profile } = values;
  const clock = cycleClock(profile);
  check(Number.isInteger(count) && count >= 64 && count <= 128, 'players');
  const binary = resolve(values.binary);
  const sha256 = createHash('sha256').update(await readFile(binary)).digest('hex');
  const file = await open(values.report, 'wx', 0o600);
  try {
    const report = { sha256, count, profile, clock, started: new Date().toISOString(), issues: {}, repeatRounds: 0 };
    await cycle(binary, count, report);
    report.finished = new Date().toISOString();
    report.ok = cyclePassed(report);
    await file.writeFile(JSON.stringify(report, null, 2) + '\n');
    console.log(report.ok ? 'PASS' : 'FAIL', report.stage);
    if (!report.ok) process.exitCode = 1;
  } finally {
    await file.close();
  }
} catch {
  console.error('Usage: --binary PATH --report NEW.json [--profile test|short] [--players 72]');
  process.exitCode = 2;
}
