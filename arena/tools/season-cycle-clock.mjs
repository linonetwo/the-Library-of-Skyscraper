import { check } from './season-http.mjs';

// Schedule::new aligns openings to Unix time, not to the authority process lifetime.
const clocks = {
  test: { intervalSeconds: 120, durationSeconds: 10 * 60, tickSeconds: 1 },
  short: { intervalSeconds: 3600, durationSeconds: 3 * 3600, tickSeconds: 2 },
};

export function cycleClock(profile) {
  check(Object.hasOwn(clocks, profile), 'profile');
  const { intervalSeconds, durationSeconds, tickSeconds } = clocks[profile];
  const ticks = durationSeconds / tickSeconds;
  const wave = intervalSeconds / tickSeconds;
  return {
    ...clocks[profile], ticks,
    // Disconnect during the last quarter of the first wave; return before the next opening.
    disconnectAt: Math.floor(wave * 3 / 4),
    reconnectAt: wave - Math.ceil(wave / 24),
    nextAt: wave + Math.ceil(3 / tickSeconds),
    restartAt: Math.floor(ticks / 2),
  };
}

export function nextOpening(clock, nowMs) {
  return (Math.floor(nowMs / (clock.intervalSeconds * 1000)) + 1) * clock.intervalSeconds;
}

export function phaseEnds({ opensAt, endsAt, tickSeconds }) {
  const ticks = (endsAt - opensAt) / tickSeconds;
  check(Number.isSafeInteger(ticks) && ticks > 0, 'duration');
  return [Math.ceil(ticks / 3), Math.ceil(2 * ticks / 3), ticks];
}
