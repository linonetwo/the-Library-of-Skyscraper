import { isDeepStrictEqual } from 'node:util';
import { check } from './season-shard-io.mjs';
import { projects } from './season-shard-rules.mjs';

function category(message) {
  if (message === '规则恢复执行') return 'recovered';
  if (/startup timeout/i.test(message)) return 'startupTimeout';
  return /timed? ?out|超时/i.test(message) ? 'timeout' : 'error';
}

// Events are transitions, not a count of failed invocations. A single failed
// turn can already have recovered by the next GET; count that transition too.
export function scriptLog() {
  const seen = new Set(), events = [], samples = {};
  function read(stage, seat, state) {
    const { shard, index, rule } = seat;
    for (const e of state.events) {
      if (e.kind !== 'script') continue;
      const kind = category(e.message);
      const key = `${shard}/${index}/${e.tick}/${kind}`;
      if (seen.has(key)) continue;
      seen.add(key);
      events.push({ stage, shard, index, rule, tick: e.tick, kind });
    }
    if (state.script?.lastError != null) {
      const key = `${stage}/${shard}/${category(state.script.lastError)}`;
      samples[key] = (samples[key] ?? 0) + 1;
    }
  }
  function summary() {
    const counts = { timeout: 0, startupTimeout: 0, error: 0, recovered: 0 };
    for (const { kind } of events) counts[kind]++;
    return { counts, events, lastErrorSamples: samples,
      failed: events.some(e => e.kind !== 'recovered') || Object.keys(samples).length > 0 };
  }
  return { read, summary };
}

const counters = ['captures', 'defeats', 'delivered', 'controlScore'];

// Read rewards from the same snapshot as the score. Legacy seasons have none.
function objectiveScore({ objectives = [] }) {
  const paid = new Set();
  let score = 0;
  for (const { state, rewardEventId, scoreValue } of objectives) {
    if (state !== 'completed') continue;
    check(rewardEventId && !paid.has(rewardEventId) &&
      Number.isSafeInteger(scoreValue) && scoreValue > 0, 'objectiveReward');
    paid.add(rewardEventId);
    score += scoreValue;
  }
  return score;
}

export function reportBalances(card) {
  const { deliveries, control, combat, objective = 0 } = card.breakdown;
  return objective === objectiveScore(card) && card.score === deliveries + control + combat + objective;
}

export function inspect(seat, state, players) {
  const { season, player, report, standings, actors, script } = state;
  const { id, rule, previous } = seat;
  check(season.id === seat.season && season.players === players && season.capacity === 256 &&
    season.tickSeconds === 1 && Number.isInteger(season.tick) && !season.bots, 'season');
  check(player.id === id && standings.length === players &&
    standings.find(s => s.id === id)?.score === player.score, 'identity');
  check(player.score === report.delivered + report.controlScore + 5 * report.defeats + objectiveScore(state), 'score');
  if (projects[rule]) {
    check(script?.sourceHash && Number.isInteger(script.publishedAtTick), 'script');
    seat.version ??= { hash: script.sourceHash, tick: script.publishedAtTick };
    check(script.sourceHash === seat.version.hash && script.publishedAtTick === seat.version.tick, 'version');
  } else {
    check(script === null && player.plan.preset === rule && player.plan.target == null, 'plan');
  }
  const own = new Map(actors.filter(a => a.owner === id).map(a => [a.id, a]));
  check(own.size === 3, 'actors');
  const frame = { tick: season.tick, home: player.home, materials: player.materials,
    score: player.score, report, own };
  if (previous) {
    check(previous.home === frame.home && frame.tick >= previous.tick &&
      [...previous.own.keys()].every(id => own.has(id)), 'regression');
    for (const k of counters) check(report[k] >= previous.report[k], 'counters');
    const income = report.delivered - previous.report.delivered;
    const spent = previous.materials + income - frame.materials;
    // Neither TS project builds or repairs. Presets can spend 20 or 2.
    check(spent >= 0 && spent % 2 === 0 && (!projects[rule] || spent === 0), 'materials');
    if (frame.tick === previous.tick) {
      check(spent === 0 && isDeepStrictEqual(previous.own, frame.own) &&
        counters.every(k => report[k] === previous.report[k]), 'sameTick');
    }
  }
  seat.previous = frame;
  return frame;
}

// Each measurement window starts with its own baseline. Offline catch-up,
// passive control income and visible opponents never count as live effects.
export function windowAudit(rounds) {
  const rows = new Map();
  function observe(seat, frame) {
    if (!rows.has(seat)) {
      rows.set(seat, { start: frame.tick, last: frame, effects: new Set(), behind: false, sample: 0 });
      return;
    }
    const row = rows.get(seat);
    // At 1 s per sweep, allow one boundary race plus one in-flight tick.
    // A long pause followed by a single catch-up must not pass as continuous play.
    row.sample++;
    if (frame.tick - row.start < row.sample - 2) row.behind = true;
    const { effects, last } = row;
    if (frame.tick <= last.tick) return;
    for (const actor of frame.own.values()) {
      const before = last.own.get(actor.id);
      if (!actor.hp || !before?.hp) continue;
      if (actor.state === 'moving' && actor.roomId !== before.roomId) effects.add('moved');
      if (actor.cargo > before.cargo) effects.add('loaded');
      if (actor.state === 'attacking') effects.add('attacked');
      if (actor.state === 'sieging') effects.add('sieged');
    }
    for (const k of ['delivered', 'captures', 'defeats']) {
      if (frame.report[k] > last.report[k]) effects.add(k);
    }
    row.last = frame;
  }
  function summary() {
    const byRule = {}, stalled = [], inactiveTS = [];
    for (const [{ index, rule }, row] of rows) {
      const counter = byRule[rule] ??= { teams: 0, advanced: 0, active: 0 };
      counter.teams++;
      if (row.sample === rounds && !row.behind && row.last.tick > row.start) counter.advanced++;
      else stalled.push(index);
      if (row.effects.size) counter.active++;
      else if (projects[rule]) inactiveTS.push(index);
      for (const key of row.effects) counter[key] = (counter[key] ?? 0) + 1;
    }
    return { checked: rows.size, byRule, stalled, inactiveTS };
  }
  return { observe, summary };
}
