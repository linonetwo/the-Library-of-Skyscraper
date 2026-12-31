import { check } from './season-shard-io.mjs';
import { projects } from './season-shard-rules.mjs';

// State T is the result of action T-1. Bound the evidence to [first, last)
// even if more ticks finish while we're paging through the timeline.
export async function framesFor(seat, first, last, fetchPage) {
  const frames = [];
  let end = last;
  while (end > first) {
    const page = await fetchPage(end, Math.min(24, end - first));
    check(page.seasonId === seat.season && page.playerId === seat.id, 'timelineOwner');
    const chunk = page.frames;
    check(chunk.length > 0 && chunk.length <= end - first &&
      chunk.every((f, i) => f.tick === end - chunk.length + i), 'timelineGap');
    frames.unshift(...chunk);
    end -= chunk.length;
  }
  return frames;
}

function applied(type, { before, after }) {
  switch (type) {
    case 'move': return after.state === 'moving' && after.roomId !== before.roomId;
    case 'gather': return after.cargo > before.cargo;
    case 'deliver': return after.state === 'delivering' && after.cargo < before.cargo;
    case 'claim': return ['claiming', 'sieging'].includes(after.state);
    case 'build': return after.state === 'building';
    case 'repair': return after.state === 'repairing';
    case 'attack': return true; // authoritative hit; simultaneous knockout still deals damage
    default: throw new Error('unknown action');
  }
}

export function auditFrames(summary, seat, frames, before, after) {
  const { rule, version } = seat;
  const row = summary.byRule[rule] ??= { teams: 0, active: 0, turns: 0, intents: {} };
  row.teams++;
  let effective = false, score = before.score;
  for (const frame of frames) {
    const { source, actors, failure } = frame;
    check(projects[rule] ? source.kind === 'script' && source.sourceHash === version.hash &&
      source.publishedAtTick === version.tick : source.kind === 'preset' && source.plan.preset === rule,
    'timelineRule');
    check(frame.scoreBefore === score && score + frame.scoreDelta === frame.scoreAfter, 'timelineScore');
    score = frame.scoreAfter;
    check(actors.length === 3 && new Set(actors.map(a => a.actorId)).size === 3 &&
      actors.every(a => before.own.has(a.actorId)), 'timelineActors');
    row.turns++;
    if (failure != null) {
      summary.failures.push({ index: seat.index, tick: frame.tick,
        kind: /timed? ?out|超时/i.test(failure) ? 'timeout' : 'error' });
      continue;
    }
    for (const member of actors) {
      const type = member.intent?.type;
      if (!type || type === 'wait') continue;
      const counts = row.intents[type] ??= { selected: 0, blocked: 0, effective: 0 };
      counts.selected++;
      if (member.blockedReason != null) counts.blocked++;
      else if (applied(type, member)) {
        counts.effective++;
        effective = true;
      }
    }
  }
  check(score === after.score, 'timelineEnd');
  if (effective) row.active++;
  else if (projects[rule]) summary.inactiveTS.push(seat.index);
}
