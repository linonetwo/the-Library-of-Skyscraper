import { valid } from "../ink/cues.ts";
import type { HallView, NetCue } from "../model.ts";
import { fields, type Net } from "./field.ts";

export type Weave = {
  fields: Net[];
  casts: NetCue[];
  entering: Set<string>;
};

// A cast controls the rod, never the lifetime, footprint or occupants.
export function weave(view: HallView, before?: HallView, old?: Weave): Weave {
  const active = fields(view);
  const entering = new Set<string>();
  const same =
    before &&
    before.layoutId === view.layoutId &&
    before.roomId === view.roomId &&
    view.tick >= before.tick;
  if (same) {
    for (const n of active) {
      for (const id of n.affected) {
        if (
          view.tick === before.tick
            ? old?.entering.has(id)
            : view.tick === before.tick + 1 &&
              !old?.fields.some((p) => p.affected.includes(id))
        )
          entering.add(id);
      }
    }
  }
  const latest = new Map<string, NetCue>();
  for (const c of view.casts ?? []) {
    if (
      c.skillId !== "slow-net" ||
      !c.id ||
      !c.castId ||
      !Number.isSafeInteger(c.tick) ||
      !Number.isSafeInteger(c.releaseTick) ||
      c.tick > view.tick ||
      c.tick < view.tick - 1
    )
      continue;
    const last = latest.get(c.castId);
    if (
      !last ||
      c.tick > last.tick ||
      (c.tick === last.tick && last.phase === "started")
    )
      latest.set(c.castId, c);
  }
  const casts = [...latest.values()].filter((c) => {
    const a = view.actors.find((a) => a.id === c.source);
    const p = c.origin,
      q = c.phase === "released" ? c.impact : c.destination;
    if (
      !a ||
      a.role !== "guard" ||
      a.hp <= 0 ||
      c.target != null ||
      (c.damage != null && c.damage !== 0) ||
      !valid(p, view) ||
      p.z % view.storey ||
      a.x !== p.x ||
      a.y !== p.y ||
      a.z !== p.z ||
      !valid(q, view) ||
      q.z !== p.z ||
      Math.hypot(p.x - q.x, p.y - q.y) > 4000
    )
      return false;
    if (c.phase === "started")
      return (
        !c.impact && c.releaseTick === c.tick + 2 && view.tick < c.releaseTick
      );
    if (
      !same ||
      c.tick !== view.tick ||
      (before.tick === view.tick && !old?.casts.some((p) => p.id === c.id))
    )
      return false;
    return c.phase === "released"
      ? c.tick === c.releaseTick
      : !c.impact && (c.phase === "interrupted" || c.phase === "rejected");
  });
  return { fields: active, casts, entering };
}
