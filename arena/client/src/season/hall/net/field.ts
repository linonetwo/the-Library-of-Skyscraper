import { valid } from "../ink/cues.ts";
import type { Actor, HallView, Point } from "../model.ts";

export type Net = {
  id: string;
  center: Point;
  radius: number;
  startTick: number;
  untilTick: number;
  affected: string[];
  polygon: Point[];
};

// Only the current /hall window can grant a field. Never synthesize a disc
// from a release, or complete a clipped edge with a guessed surface.
export function fields(view: HallView): Net[] {
  if (!view.nets?.length) return [];
  const seen = new Set<string>();
  return view.nets.filter((n) => {
    if (
      !n?.id ||
      seen.has(n.id) ||
      !Number.isSafeInteger(n.startTick) ||
      !Number.isSafeInteger(n.untilTick) ||
      n.startTick > view.tick ||
      view.tick >= n.untilTick ||
      !valid(n.center, view) ||
      n.center.z % view.storey ||
      n.radius !== 1500 ||
      !Array.isArray(n.affected) ||
      !Array.isArray(n.polygon) ||
      n.polygon.length < 3 ||
      !n.polygon.every(
        (p) =>
          valid(p, view) &&
          p.z === n.center.z &&
          Math.hypot(p.x - n.center.x, p.y - n.center.y) <= n.radius,
      )
    )
      return false;
    seen.add(n.id);
    return true;
  });
}

// Spend the texture frames on tightening and sequential thread breaks.
// The intervening ticks share a single taut weave.
export function tension(net: Net, time: number, reduced: boolean) {
  if (time < net.startTick || time >= net.untilTick) return;
  if (reduced) return 0.5;
  const enter = time - net.startTick;
  const leave = net.untilTick - time;
  return enter < 1 ? enter / 2 : leave < 1 ? 1 - leave / 2 : 0.5;
}

// "affected" is authoritative, never a client distance test. Reject
// redacted, upstairs or party actors even if a stale id is still listed.
export function bindings(n: Net, actors: Actor[]) {
  return actors.filter(
    (a) =>
      a.owner === "pve" &&
      a.hp > 0 &&
      a.z === n.center.z &&
      a.surface !== "stair" &&
      n.affected.includes(a.id),
  );
}
