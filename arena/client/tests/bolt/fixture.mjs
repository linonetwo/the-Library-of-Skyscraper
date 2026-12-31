// Section 3 golden vectors, in mm. These are server observations, not a
// simulation: neither launch nor the first clear segment changes HP.
export const origin = { x: 17400, y: 15600, z: 5000 };
export const muzzle = { ...origin, z: 6600 };
export const middle = { x: 18634, y: 17246, z: 3171 };
export const hit = { x: 19127, y: 17904, z: 1800 };
export const board = { x: 17976, y: 15408, z: 5000 };
export const guard = {
  ...origin,
  id: "p1-guard",
  owner: "p1",
  role: "guard",
  hp: 100,
  surface: "bridge",
  state: "casting",
};
export const target = {
  x: 19200,
  y: 18000,
  z: 0,
  id: "pve:5:0:36",
  owner: "pve",
  role: "guard",
  hp: 80,
  surface: "floor",
  state: "guarding",
};

export function cue(seq, phase, extra = {}) {
  const castId = "p1:41:7";
  return {
    id: `${castId}:bolt:${seq}`,
    castId,
    seq,
    phase,
    tick: seq ? 42 + seq : 41,
    startedTick: 41,
    releaseTick: 43,
    skillId: "folio-bolt",
    fxRevision: "quillFlight-v1",
    source: guard.id,
    origin,
    originSurface: "bridge",
    muzzle,
    damage: 0,
    ...extra,
  };
}
export function segment(from, to, toTick = 44) {
  return { from, to, fromTick: toTick - 1, toTick };
}
export function hall(tick, blocked = false) {
  const events = [cue(0, "started"), cue(1, "released")];
  if (blocked) {
    events.push(
      cue(2, "miss", {
        segment: segment(muzzle, board),
        impact: board,
        impactSurface: "bridge",
        reason: "cover",
      }),
    );
  } else {
    events.push(cue(2, "flight", { segment: segment(muzzle, middle) }));
    events.push(
      cue(3, "hit", {
        segment: segment(middle, hit, 45),
        impact: hit,
        target: target.id,
        damage: 12,
      }),
    );
  }
  return {
    version: "atrium-v1",
    roomId: "pcg:5:0",
    layoutId: "atrium-fixture",
    tick,
    width: 36000,
    depth: 30000,
    storey: 5000,
    floors: [],
    events: [],
    well: { x: [10000, 26000], y: [7000, 23000] },
    bridge: { x: [10000, 26000], y: [14000, 16000] },
    stairs: [
      { x: [3000, 6000], y: [10000, 20000] },
      { x: [30000, 33000], y: [10000, 20000] },
    ],
    vent: { x: [27000, 29000], y: [3000, 5000] },
    furniture: [],
    actors: [
      guard,
      blocked
        ? { ...target, y: 15000 }
        : { ...target, hp: tick >= 45 ? 68 : 80 },
    ],
    casts: events.filter((e) => e.tick <= tick && e.tick > tick - 4),
  };
}
