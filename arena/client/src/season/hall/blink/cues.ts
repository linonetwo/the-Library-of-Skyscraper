import type { HallView, Point } from "../model.ts";
import { valid, type Cue } from "../ink/cues.ts";

export type BlinkCue = Omit<Cue, "skillId" | "damage"> & {
  skillId: "blink";
  destination?: Point | null;
  damage?: number | null;
};
export type Fold = {
  cue: BlinkCue;
  caster: string;
  origin: Point;
  landing?: Point;
  // Local presentation only. Never write a completion flag into a wire cue.
  finish?: "pending" | "tail";
};

function same(a: Point, b: Point) {
  return a.x === b.x && a.y === b.y && a.z === b.z;
}

function witnessed(previous: Fold, cue: BlinkCue, origin: Point) {
  const start = previous.cue;
  const goal = cue.phase === "released" ? cue.impact : cue.destination;
  return (
    start.phase === "started" &&
    start.tick < cue.tick &&
    cue.tick <= cue.releaseTick &&
    start.releaseTick === cue.releaseTick &&
    same(previous.origin, origin) &&
    (!start.destination || !goal || same(start.destination, goal))
  );
}

// The server retains four ticks of outcomes. A refreshed frame may keep an
// animation but a new observer must not replay a relocation from history.
export function folds(view: HallView, before?: HallView, playing: Fold[] = []) {
  const result: Fold[] = [];
  if (!view.casts?.length) return result;
  const latest = new Map<string, BlinkCue>();
  for (const c of view.casts) {
    if (
      c.skillId !== "blink" ||
      !c.id ||
      !c.castId ||
      !Number.isSafeInteger(c.tick) ||
      !Number.isSafeInteger(c.releaseTick) ||
      c.tick > view.tick ||
      c.tick < view.tick - 1
    )
      continue;
    const old = latest.get(c.castId);
    if (
      !old ||
      old.tick < c.tick ||
      (old.tick === c.tick && old.phase === "started")
    )
      latest.set(c.castId, c);
  }
  for (const cue of latest.values()) {
    const { tick, releaseTick, phase, origin, destination, impact } = cue;
    const actor = view.actors.find((a) => a.id === cue.source);
    if (
      !actor ||
      actor.hp <= 0 ||
      actor.role !== "guard" ||
      cue.target != null ||
      (cue.damage != null && cue.damage !== 0) ||
      !valid(origin, view) ||
      origin.z % view.storey
    )
      continue;
    const previous = playing.find(
      (f) => f.cue.castId === cue.castId && f.caster === actor.id,
    );
    let finish: Fold["finish"];
    if (phase === "started") {
      if (releaseTick !== tick + 2 || view.tick >= releaseTick) continue;
    } else {
      if (
        !before ||
        before.roomId !== view.roomId ||
        before.layoutId !== view.layoutId ||
        view.tick < before.tick ||
        tick > before.tick + 2
      )
        continue;
      const repeat =
        previous?.cue.id === cue.id &&
        previous.cue.phase === phase &&
        previous.cue.tick === tick &&
        previous.cue.releaseTick === releaseTick &&
        same(previous.origin, origin) &&
        (!previous.landing || (!!impact && same(previous.landing, impact)));
      const observed =
        previous && before.tick < tick && witnessed(previous, cue, origin);
      if (tick === view.tick - 1) {
        // Either we missed the poll or the next snapshot cancelled the
        // release frame. No tail on entry, after a visibility gap or twice.
        if (!observed && !(repeat && previous.finish)) continue;
        finish = "tail";
      } else if (tick === before.tick) {
        if (!repeat) continue;
        finish = previous.finish;
      } else if (observed) finish = "pending";
    }
    if (phase === "released") {
      if (
        tick !== releaseTick ||
        !valid(impact, view) ||
        !same(actor, impact) ||
        origin.z !== impact.z ||
        same(origin, impact) ||
        Math.hypot(impact.x - origin.x, impact.y - origin.y) > 3000 ||
        (destination != null && !same(destination, impact))
      )
        continue;
      result.push({ cue, caster: actor.id, origin, landing: impact, finish });
    } else if (
      (phase === "started" ||
        phase === "rejected" ||
        phase === "interrupted") &&
      !impact &&
      same(actor, origin)
    ) {
      result.push({ cue, caster: actor.id, origin, finish });
    }
  }
  return result;
}
