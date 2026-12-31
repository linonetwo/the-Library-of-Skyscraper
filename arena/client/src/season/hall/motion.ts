import { clamp, project, type Actor, type HallView } from "./model.ts";
import { impacts, type Impact } from "./combat.ts";
import { selectCasts, type Cast } from "./ink/cues.ts";
import { folds, type Fold } from "./blink/cues.ts";
import { weave, type Weave } from "./net/cues.ts";
import { selectBolts, type BoltCue } from "./bolt/cues.ts";

// Pure presentation history: never advance beyond a received pair of samples.
export type Pose = Actor & {
  facing?: number;
  stride?: number;
};
export type Motion = {
  observer?: string;
  season?: string;
  bolts: BoltCue[];
  folds: Fold[];
  weave: Weave;
  casts: Cast[];
  hits: Impact[];
  view: HallView;
  start: number;
  duration: number;
  tracks: {
    from: Actor;
    to: Actor;
    distance: number;
    facing: number;
    path: number;
  }[];
};

export function advance(
  view: HallView,
  prior: Motion | undefined,
  now: number,
  tickMs: number,
  player?: string,
  season?: string,
): Motion {
  const previous =
    prior?.observer === player && prior?.season === season ? prior : undefined;
  if (previous?.view === view) return previous;
  const gap = previous ? view.tick - previous.view.tick : 0;
  const sameHall =
    previous &&
    previous.view.roomId === view.roomId &&
    previous.view.layoutId === view.layoutId;
  const consecutive = sameHall && gap > 0 && gap <= 2;
  const before = new Map(
    (consecutive ? previous.tracks : []).map((t) => [t.to.id, t]),
  );
  // Even a skipped release poll must not animate a walk through the gap.
  const jumped = new Set<string>();
  if (consecutive)
    for (const c of view.casts ?? [])
      if (
        c.skillId === "blink" &&
        c.phase === "released" &&
        c.source &&
        c.impact &&
        c.tick > previous.view.tick &&
        c.tick <= view.tick
      )
        jumped.add(c.source);
  const tracks = view.actors.map((to) => {
    const last = jumped.has(to.id) ? undefined : before.get(to.id);
    const a = last?.to ?? to;
    const step = Math.hypot(to.x - a.x, to.y - a.y, to.z - a.z);
    // #331 converges from the ground formation in five short diagonal
    // steps, in either direction. Don't join across a missed turn, a
    // relocation, an upper-floor opening or a change of stair lane.
    const approach =
      gap === 1 &&
      a.z === 0 &&
      to.z === 0 &&
      a.surface === "floor" &&
      to.surface === "floor" &&
      to.state === "moving";
    const straight =
      to.z === a.z
        ? approach || to.x === a.x || to.y === a.y
        : to.x === a.x && to.y - a.y === 2 * (to.z - a.z);
    const distance =
      step <= 2300 * gap && straight && last?.to.owner === to.owner ? step : 0;
    const from = distance ? a : to;
    const dx = project(to).x - project(from).x;
    return {
      from,
      to,
      distance,
      facing: Math.sign(dx) || last?.facing || (to.role === "guard" ? -1 : 1),
      path: (last?.path ?? 0) + distance,
    };
  });
  const casts = selectCasts(view, previous?.view, previous?.casts);
  return {
    view,
    observer: player,
    season,
    bolts: selectBolts(view, previous?.view, previous?.bolts),
    casts,
    folds: folds(view, previous?.view, previous?.folds),
    weave: weave(view, previous?.view, previous?.weave),
    hits: impacts(previous?.view, view, now, player, casts),
    // Revalidate visibility on a refreshed snapshot but don't restart a
    // phase when the same server tick is delivered twice.
    start: sameHall && gap === 0 ? previous.start : now,
    duration: tracks.some((t) => t.distance) ? Math.min(tickMs, 1250) : 0,
    tracks,
  };
}

export function sample(m: Motion, now: number): Pose[] {
  const t = m.duration ? clamp((now - m.start) / m.duration, 0, 1) : 1;
  return m.tracks.map(({ from, to, facing, distance, path }) => {
    if (!distance) return { ...to, facing };
    const lerp = (a: number, b: number) => a + (b - a) * t;
    const z = lerp(from.z, to.z);
    return {
      ...to,
      x: lerp(from.x, to.x),
      y: lerp(from.y, to.y),
      z,
      facing,
      stride: (path - distance * (1 - t)) / 1450,
      surface: z % m.view.storey ? "stair" : to.surface,
    };
  });
}
