import { isDeepStrictEqual as equal } from 'node:util';
import { check } from './season-http.mjs';
import { strategies } from './season-cycle-rules.mjs';
import { phaseEnds } from './season-cycle-clock.mjs';

const phases = ['opening', 'expansion', 'conflict', 'settled'];
const fields = ['delivered', 'captures', 'defeats', 'controlScore'];
const uint = n => Number.isSafeInteger(n) && n >= 0;

export function cyclePassed(report) {
  return report.stage === 'complete' && !Object.keys(report.issues).length &&
    Object.values(report.requestsMs).every(v => v.failed === 0);
}

// The authority records changes in lastError at the action tick. A single
// response can contain both a failure and its recovery, even with lastError=null.
export function scriptMonitor(report) {
  const seen = new Set();
  report.scriptEvents = [];
  return ({ events, season }, { seat, strategy, published }, source) => {
    check(Array.isArray(events), 'events');
    for (const e of events) {
      if (e.kind !== 'script') continue;
      check(uint(e.tick) && e.tick <= season.tick && typeof e.message === 'string', 'scriptEvent');
      if (e.tick < published) continue;
      // Only fixed classifications go into the report, never server messages.
      const type = e.message === '规则恢复执行' ? 'recovered' :
        e.message === 'season script worker startup timeout' ? 'startupTimeout' :
        e.message === 'season script worker timeout' ? 'workerTimeout' :
        /timeout|timed out/i.test(e.message) ? 'otherTimeout' : 'scriptError';
      const key = `${seat}:${e.tick}:${type}`;
      if (seen.has(key)) continue;
      seen.add(key);
      report.scriptEvents.push({ seat, strategy, tick: e.tick, type, observed: season.tick, source });
      if (type !== 'recovered') {
        report.issues[type] = (report.issues[type] ?? 0) + 1;
      }
    }
  };
}

export function auditBoard(board, roster) {
  const seen = new Set();
  let score = Infinity, rank;
  for (const [i, row] of board.entries()) {
    check(roster.has(row.id) && !seen.has(row.id), 'roster');
    seen.add(row.id);
    check(uint(row.score) && row.score <= score, 'order');
    if (row.score !== score) rank = i + 1;
    check(row.rank === rank, 'rank');
    score = row.score;
  }
  check(seen.size === roster.size, 'roster');
}

// This poll is one authority snapshot. Fetching /report here could cross a tick.
function objectiveScore({ objectives = [], season }, ends) {
  const paid = new Set();
  const seen = new Set();
  const receipts = [];
  let score = 0;
  check(Array.isArray(objectives), 'objectives');
  for (const goal of objectives) {
    check(!seen.has(goal.phase) && phases.slice(0, 3).includes(goal.phase), 'objectivePhase');
    seen.add(goal.phase);
    if (goal.state !== 'completed') {
      check(['available', 'active', 'expired'].includes(goal.state) &&
        goal.rewardEventId === null && goal.completedAtTick === null, 'objectiveState');
      continue;
    }
    const { rewardEventId: id, completedAtTick: at, scoreValue } = goal;
    const i = phases.indexOf(goal.phase);
    check(typeof id === 'string' && id.length > 0 && !paid.has(id) &&
      goal.startsAtTick === (ends[i - 1] ?? 0) && goal.expiresAtTick === ends[i] &&
      uint(at) && at >= goal.startsAtTick && at < goal.expiresAtTick && at < season.tick &&
      uint(scoreValue) && scoreValue > 0 && uint(goal.progress) && goal.progress > 0 &&
      goal.progress === goal.progressRequired, 'objectiveReward');
    paid.add(id);
    receipts.push({ phase: goal.phase, objectiveId: goal.objectiveId,
      completedAtTick: at, scoreValue, rewardEventId: id });
    score += scoreValue;
  }
  return { objective: score, receipts };
}

export function auditCard(card, p) {
  const { season, standings, result, objectives = [] } = p.final;
  const { breakdown, scoreLedger } = card;
  check(card.playerId === p.id && card.season.id === season.id && card.season.tick === season.tick &&
    card.season.phase === 'settled' && card.score === result.score && card.rank === result.rank &&
    equal(card.report, result.report) && equal(card.standings, standings), 'personalReport');
  check(equal(card.closedPhases.map(c => c.throughTick), phaseEnds(season)) &&
    card.closedPhases.at(-1).score === card.score, 'phaseScores');
  check(equal(card.objectives ?? [], objectives) && (breakdown.objective ?? 0) === p.objective &&
    breakdown.deliveries === p.report.delivered && breakdown.control === p.report.controlScore &&
    breakdown.combat === 5 * p.report.defeats &&
    Object.values(breakdown).reduce((a, b) => a + b, 0) === card.score, 'breakdown');
  if (!scoreLedger) {
    check(!objectives.length, 'ledger');
    return;
  }

  // Receipts survive eviction. Only sequences above droppedEvents still have a ledger row.
  const { droppedEvents, events, bySource } = scoreLedger;
  check(uint(droppedEvents) && (bySource.objective ?? 0) === p.objective, 'ledger');
  let retained = 0;
  for (const g of objectives) {
    if (g.state !== 'completed') continue;
    const seq = Number(g.rewardEventId.split(':').at(-1));
    check(uint(seq) && seq > 0 && g.rewardEventId === `${season.id}:${p.id}:${seq}`, 'rewardOwner');
    if (seq <= droppedEvents) continue;
    const e = events[seq - droppedEvents - 1];
    check(e?.source === 'objective' && e.eventId === g.rewardEventId && e.playerId === p.id &&
      e.objectiveId === g.objectiveId && e.tick === g.completedAtTick &&
      e.amount === g.scoreValue && e.phase === g.phase, 'rewardLedger');
    retained++;
  }
  check(retained === events.filter(e => e.source === 'objective').length, 'rewardLedger');
}

export function auditState(x, p, season, roster, monitor, source) {
  const { player, season: s, standings, report, result, script } = x;
  check(s.id === season.id && player.id === p.id && player.home === p.home, 'identity');
  check(s.players === roster.size && s.opensAt === season.opensAt && s.endsAt === season.endsAt &&
    s.capacity === season.capacity && s.tickSeconds === season.tickSeconds, 'profile');
  const ends = phaseEnds(season);
  const ticks = ends.at(-1);
  check(uint(s.tick) && s.tick >= p.tick && s.tick <= ticks &&
    s.phase === phases[Math.floor(s.tick * 3 / ticks)], 'phaseOrTick');
  check(equal(player.plan, p.plan), 'plan');
  if (p.hash) {
    check(script?.sourceHash === p.hash && script.publishedAtTick === p.published, 'project');
    monitor(x, p, source);
  } else check(script === null, 'preset');
  auditBoard(standings, roster);
  const row = standings.find(r => r.id === p.id);
  check(fields.every(k => uint(report[k]) && report[k] >= (p.report?.[k] ?? 0)), 'report');
  const { objective, receipts } = objectiveScore(x, ends);
  check(objective >= (p.objective ?? 0) && row.score === player.score &&
    player.score === report.delivered + 5 * report.defeats + report.controlScore + objective, 'score');
  check(!p.receipts || equal(p.receipts, receipts.slice(0, p.receipts.length)), 'rewardChanged');
  const spent = 12 + report.delivered - player.materials;
  check(uint(player.materials) && uint(spent) && spent % 2 === 0 && spent >= (p.spent ?? 0), 'spend');
  if (s.tick === ticks) {
    check(equal(result, { report, score: row.score, rank: row.rank }), 'result');
    if (p.final) check(equal(p.final, x), 'finalChanged');
    p.final = x;
  } else check(result === null, 'earlyResult');

  const own = x.actors.filter(a => a.owner === p.id);
  check(own.length === 3 && new Set(own.map(a => a.id)).size === 3, 'actors');
  for (const a of own) {
    if (a.state === 'attacking') p.attacked = true;
    if (a.state === 'moving' && a.roomId !== p.home) p.moved = true;
  }
  p.phases.add(s.phase);
  p.tick = s.tick;
  p.report = report;
  p.objective = objective;
  p.receipts = receipts;
  p.spent = spent;
  if (script) check(script.lastError === null, /timeout/i.test(script.lastError) ? 'scriptTimeout' : 'scriptError');
}

export function summarize(seats) {
  return Object.fromEntries(strategies.map(strategy => {
    const group = seats.filter(p => p.strategy === strategy && p.final);
    const sum = fn => group.reduce((total, p) => total + fn(p), 0);
    const total = Object.fromEntries(fields.map(k => [k, sum(p => p.report[k])]));
    total.objective = sum(p => p.objective);
    total.spent = sum(p => p.spent);
    total.materials = sum(p => p.final.player.materials);
    total.score = sum(p => p.final.result.score);
    const ranks = group.map(p => p.final.result.rank);
    return [strategy, {
      teams: group.length, moved: sum(p => Number(!!p.moved)), attacked: sum(p => Number(!!p.attacked)),
      bestRank: ranks.length ? Math.min(...ranks) : null,
      meanRank: ranks.length ? +(sum(p => p.final.result.rank) / ranks.length).toFixed(2) : null,
      total, mean: Object.fromEntries(Object.entries(total).map(([k, v]) =>
        [k, group.length ? +(v / group.length).toFixed(2) : null])),
    }];
  }));
}
