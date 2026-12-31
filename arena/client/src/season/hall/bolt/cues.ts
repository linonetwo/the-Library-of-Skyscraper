import type { HallView, Point } from "../model.ts";

export type Support =
  "floor:0" | "floor:1" | "floor:2" | "bridge" | "stair:0" | "stair:1";
export type BoltCue = {
  skillId: "folio-bolt";
  fxRevision: "quillFlight-v1";
  id: string;
  castId: string;
  seq: 0 | 1 | 2 | 3;
  tick: number;
  startedTick: number;
  releaseTick: number;
  source: string;
  origin: Point;
  originSurface: Support;
  muzzle: Point;
  phase:
    | "started"
    | "interrupted"
    | "rejected"
    | "released"
    | "flight"
    | "hit"
    | "miss";
  segment?: { from: Point; to: Point; fromTick: number; toTick: number };
  target?: string;
  impact?: Point;
  impactSurface?: Support;
  reason?: "cover" | "outside" | "rangeEnd" | "targetGone";
  damage: number;
};

export function samePoint(a: Point, b: Point) {
  return a.x === b.x && a.y === b.y && a.z === b.z;
}

function valid(c: BoltCue, v: HallView) {
  // Unlike a foot, an airborne endpoint can be above F2 or on the outer edge.
  const inside = (p?: Point) =>
    !!p &&
    [p.x, p.y, p.z].every(Number.isSafeInteger) &&
    p.x >= 0 &&
    p.x <= v.width &&
    p.y >= 0 &&
    p.y <= v.depth &&
    p.z >= 0 &&
    p.z <= 3 * v.storey;
  const { tick, seq, phase, startedTick, releaseTick, segment: s } = c;
  if (
    c.fxRevision !== "quillFlight-v1" ||
    !c.source ||
    !c.castId ||
    c.id !== `${c.castId}:bolt:${seq}` ||
    !inside(c.origin) ||
    !inside(c.muzzle) ||
    ![tick, startedTick, releaseTick].every(Number.isSafeInteger) ||
    releaseTick !== startedTick + 2 ||
    tick > v.tick ||
    tick <= v.tick - 4 ||
    (phase !== "hit" && (c.damage !== 0 || c.target != null))
  )
    return false;
  if (seq === 0) return phase === "started" && tick === startedTick && !s;
  if (seq === 1)
    return (
      !s &&
      (phase === "released"
        ? tick === releaseTick
        : (phase === "rejected" || phase === "interrupted") &&
          tick >= startedTick &&
          tick <= releaseTick)
    );
  if (
    (seq !== 2 && seq !== 3) ||
    !s ||
    tick !== releaseTick + seq - 1 ||
    s.fromTick !== tick - 1 ||
    s.toTick !== tick ||
    !inside(s.from) ||
    !inside(s.to) ||
    (seq === 2 && !samePoint(s.from, c.muzzle)) ||
    (c.impact && !samePoint(s.to, c.impact))
  )
    return false;
  if (phase === "hit")
    return (
      !!c.target && !!c.impact && Number.isSafeInteger(c.damage) && c.damage > 0
    );
  if (phase === "miss") return c.reason !== "cover" || !!c.impact;
  return phase === "flight" && seq === 2 && !c.impact;
}

// Keep nothing outside the current authorized window. Reconnection may
// restore a windup, never an old impact. A missing segment is not inferred.
export function selectBolts(
  view: HallView,
  before?: HallView,
  playing: BoltCue[] = [],
) {
  const same =
    before &&
    before.roomId === view.roomId &&
    before.layoutId === view.layoutId &&
    before.tick <= view.tick;
  const latest = new Map<string, BoltCue>();
  for (const c of view.casts ?? []) {
    if (c.skillId !== "folio-bolt" || !valid(c, view)) continue;
    const prior = latest.get(c.castId);
    if (!prior || prior.seq < c.seq) latest.set(c.castId, c);
  }
  return [...latest.values()].filter((c) => {
    if (c.phase === "started") return view.tick < c.releaseTick;
    if (!same) return false;
    const age = view.tick - c.tick;
    if (age > 1 || (age && c.phase !== "hit" && c.phase !== "miss"))
      return false;
    if (age || before.tick === view.tick)
      return playing.some((old) => old.id === c.id);
    return true;
  });
}
