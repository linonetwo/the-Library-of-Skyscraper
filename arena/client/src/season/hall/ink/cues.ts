import { timedPhaseFrame } from "../../../registeredAnchors.ts";
import type { HallView, Point } from "../model.ts";

export type Cue = {
  id: string;
  castId: string;
  tick: number;
  releaseTick: number;
  skillId: "ink-strike";
  phase: "started" | "released" | "interrupted" | "rejected";
  source?: string | null;
  target?: string | null;
  origin?: Point | null;
  impact?: Point | null;
  damage?: number;
};

export type Cast = {
  cue: Cue;
  caster?: string;
  landing?: Point;
};

export function valid(p: Point | null | undefined, v: HallView): p is Point {
  return (
    !!p &&
    [p.x, p.y, p.z].every(Number.isSafeInteger) &&
    p.x >= 0 &&
    p.x < v.width &&
    p.y >= 0 &&
    p.y < v.depth &&
    p.z >= 0 &&
    p.z <= 2 * v.storey
  );
}

// Rebuild from the authorized window, not the previous actors. A terminal
// cue supersedes its start even if the source or target was redacted.
export function selectCasts(
  view: HallView,
  before?: HallView,
  playing: Cast[] = [],
): Cast[] {
  if (!view.casts?.length) return [];
  const continuing =
    before &&
    before.roomId === view.roomId &&
    before.layoutId === view.layoutId &&
    view.tick >= before.tick;
  const latest = new Map<string, Cue>();
  for (const cue of view.casts) {
    if (
      !cue.id ||
      !cue.castId ||
      cue.skillId !== "ink-strike" ||
      !Number.isSafeInteger(cue.tick) ||
      !Number.isSafeInteger(cue.releaseTick) ||
      cue.tick > view.tick ||
      cue.tick <= view.tick - 4
    )
      continue;
    const old = latest.get(cue.castId);
    if (
      !old ||
      cue.tick > old.tick ||
      (cue.tick === old.tick && old.phase === "started")
    )
      latest.set(cue.castId, cue);
  }
  const actors = new Map(
    view.actors.filter((a) => a.hp > 0).map((a) => [a.id, a]),
  );
  const result: Cast[] = [];
  for (const cue of latest.values()) {
    const { phase, tick, origin, impact, releaseTick } = cue;
    // A slow poll can skip the release between windup and recovery. Keep
    // only the fading footprint of an observed cast, never replay the ray.
    const late =
      continuing &&
      phase === "released" &&
      before.tick === tick - 1 &&
      view.tick === tick + 1 &&
      playing.some(
        (p) => p.cue.phase === "started" && p.cue.castId === cue.castId,
      );
    if (phase === "started") {
      if (view.tick >= releaseTick) continue;
    } else {
      if (!continuing || (phase !== "interrupted" && phase !== "released"))
        continue;
      const recovery = phase === "released" && view.tick === tick + 1;
      if (tick !== view.tick && !recovery) continue;
      if (
        !late &&
        (recovery || tick <= before.tick) &&
        !playing.some((c) => c.cue.id === cue.id)
      )
        continue;
      if (phase === "released" && tick !== releaseTick) continue;
    }
    const source = cue.source ? actors.get(cue.source) : undefined;
    const target = cue.target ? actors.get(cue.target) : undefined;
    const caster =
      !late &&
      source?.role === "guard" &&
      valid(origin, view) &&
      source.x === origin.x &&
      source.y === origin.y &&
      source.z === origin.z
        ? source.id
        : undefined;
    const landing =
      phase === "released" &&
      target &&
      valid(impact, view) &&
      (tick === view.tick ||
        (late &&
          target.x === impact.x &&
          target.y === impact.y &&
          target.z === impact.z)) &&
      Math.floor(impact.z / view.storey) ===
        Math.floor(target.z / view.storey) &&
      Number.isSafeInteger(cue.damage) &&
      (cue.damage ?? 0) > 0
        ? impact
        : undefined;
    if (caster || landing) result.push({ cue, caster, landing });
  }
  return result;
}

// Absolute ticks, exactly the registered 0–2 / 3–4 / 5–7 pose ranges.
export function pose(cue: Cue, time: number, reduced: boolean) {
  const { tick, releaseTick, phase } = cue;
  if (time < tick) return;
  if (phase === "started" && time < releaseTick) {
    return {
      frame: reduced
        ? 1
        : timedPhaseFrame(time, tick, releaseTick, 1, { first: 0, last: 2 })!,
      age: reduced ? 0.58 : (time - tick) / (releaseTick - tick),
      phase: 0,
    };
  }
  if (phase === "interrupted" && time < tick + 0.6)
    return { frame: 2, age: reduced ? 0.55 : (time - tick) / 0.6, phase: 1 };
  if (phase === "released" && time < tick + 2) {
    const recover = time >= tick + 1;
    const first = recover ? 5 : 3,
      start = recover ? tick + 1 : tick;
    return {
      frame: reduced
        ? first
        : timedPhaseFrame(time, start, start + 1, 1, {
            first,
            last: recover ? 7 : 4,
          })!,
      age: reduced ? 0.35 : time - tick,
      phase: recover ? 4 : 2,
    };
  }
}
