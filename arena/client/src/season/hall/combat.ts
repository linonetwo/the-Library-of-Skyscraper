import type { Actor, HallView } from "./model.ts";
import type { Cast } from "./ink/cues.ts";

export type HitEvent = {
  id: string;
  tick: number;
  kind: "melee" | "shot";
  source?: string | null;
  target: string;
  damage: number;
};

export type Impact = {
  target: string;
  damage: number;
  start: number;
  strikes: { source: string; kind: HitEvent["kind"] }[];
};

export const duration = 850;

// Never read attack orders, standings, state.actors or a last-known position.
// Only actors still authorized by this particular hall can take part.
export function impacts(
  before: HallView | undefined,
  view: HallView,
  now: number,
  player?: string,
  casts: Cast[] = [],
): Impact[] {
  if (
    !before ||
    before.layoutId !== view.layoutId ||
    before.roomId !== view.roomId ||
    before.tick >= view.tick
  )
    return [];
  const actors = new Map(view.actors.map((a) => [a.id, a]));
  const old = new Map(before.actors.map((a) => [a.id, a]));
  const same = (a: Actor) => old.get(a.id)?.owner === a.owner;
  const seen = new Set((before.events ?? []).map((e) => e.id));
  const byTarget = new Map<string, Impact>();
  for (const e of view.events ?? []) {
    if (
      !e.id ||
      seen.has(e.id) ||
      e.tick <= before.tick ||
      e.tick > view.tick ||
      !Number.isSafeInteger(e.damage) ||
      e.damage <= 0 ||
      (e.kind !== "shot" && e.kind !== "melee")
    )
      continue;
    const target = actors.get(e.target);
    if (!target) continue;
    seen.add(e.id);
    const hit: Impact = byTarget.get(e.target) ?? {
      target: e.target,
      damage: 0,
      start: now,
      strikes: [],
    };
    hit.damage += e.damage;
    const source = e.source ? actors.get(e.source) : undefined;
    if (source && source.id !== e.target && e.tick === view.tick)
      hit.strikes.push({ source: source.id, kind: e.kind });
    byTarget.set(e.target, hit);
  }
  for (const { cue, landing } of casts) {
    if (!landing || !cue.target || !cue.damage || seen.has(cue.id)) continue;
    const target = cue.target;
    const hit = byTarget.get(target) ?? {
      target,
      damage: 0,
      start: now,
      strikes: [],
    };
    hit.damage += cue.damage;
    byTarget.set(target, hit);
    seen.add(cue.id);
  }
  // Aggregate once per target. A net HP change is a fallback, never another hit.
  for (const a of actors.values()) {
    if (!same(a) || byTarget.has(a.id)) continue;
    // The delayed flight owns its impact, even with no legacy events list.
    if (
      view.casts?.some(
        (c) =>
          c.skillId === "folio-bolt" &&
          c.phase === "hit" &&
          c.tick === view.tick &&
          c.target === a.id,
      )
    )
      continue;
    // An empty, filtered history is not a legacy server. In particular,
    // never recreate a third party's private exchange by differencing HP.
    if (view.events !== undefined && a.owner !== player) continue;
    const damage = old.get(a.id)!.hp - a.hp;
    if (damage > 0)
      byTarget.set(a.id, { target: a.id, damage, start: now, strikes: [] });
  }
  return [...byTarget.values()];
}
