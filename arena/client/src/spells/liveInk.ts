import type { Snapshot } from "../types";
import { project } from "../isoGeometry.ts";
import { inkCue, type Point } from "./events.ts";

export type InkPose = Point & {
  id: string;
  animation: string;
  staffTip?: Point;
  castReleaseTip?: Point;
};
type Floor = { center: Point; half: number };
export type Viewport = { left: number; top: number; right: number; bottom: number };

/** Conservative projected bounds. WebGL clips partial strokes to the viewport. */
export function intersects(view: Viewport, at: Point, w: number, h: number, angle: number) {
  const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle));
  const dx = w * cos + h * sin, dy = h * cos + w * sin;
  return at.x + dx >= view.left && at.x - dx <= view.right &&
    at.y + dy >= view.top && at.y - dy <= view.bottom;
}

export type InkSample = {
  key: string;
  age: number;
  depth: number;
} & (
  | { kind: "charge" | "break"; tip: Point }
  | { kind: "strike"; tip?: Point; impact: Point; floor: Floor; eventId: number; point: Point }
);

export function inkProfile() {
  return new URLSearchParams(window.location.search).get("fx") === "shader";
}

// sim8 has no historical source or trajectory. Only the delivered rooms and
// entities can authorize a visual; the complete layout alone cannot.
function floorFor(s: Snapshot, roomId: string): Floor | undefined {
  if (!s.rooms.some(room => room.id === roomId)) return;
  const room = s.worldMap?.rooms.find(r => r.id === roomId);
  if (!room) return;
  // mapLayout enumerates tile centres inclusively. Clip at the outer tile edge.
  return { center: room.center, half: (room.floorHalfSize ?? 2) + 0.5 };
}

function inside({ center, half }: Floor, p?: Point) {
  return p && Math.max(Math.abs(p.x - center.x), Math.abs(p.y - center.y)) <= half;
}

/** Pure projection, including after a discontinuous seek. No wall clock or
 * previously seen poses: removing an entity also removes its attachment. */
export function selectInkCues(
  s: Snapshot, time: number, poses: readonly InkPose[], duration: number,
): InkSample[] {
  const samples: InkSample[] = [];
  if ((s.simulationVersion ?? 0) < 8 || !s.tactics) return samples;
  const tickMs = s.tickDurationMs ?? 500;
  const key = (id: string, tick: number) => `${s.sessionId}:${id}:${tick}`;
  const ended = new Set<string>();
  for (const { id, tick, tactical: event } of s.events) {
    const elapsed = time - tick * tickMs;
    if (event?.action !== "cast" || tick > s.tick || elapsed < 0) continue;
    if (event.phase !== "interrupted" && event.phase !== "released") continue;
    if (elapsed >= duration) continue;
    const state = s.tactics.actorStates.find(a => a.actorId === event.actorId);
    const cast = state?.cast;
    if (cast && tick >= cast.startedTick && event.targetId === cast.targetId)
      ended.add(event.actorId);

    const actor = s.actors.find(a => a.id === event.actorId);
    const pose = tick === s.tick && actor && poses.find(p => p.id === actor.id);
    const origin = actor && floorFor(s, actor.roomId);
    const source = pose && origin && inside(origin, actor?.worldPosition) ? pose : undefined;
    const eventKey = key(`event:${id}`, tick);
    if (event.phase === "interrupted") {
      if (!source || elapsed >= 250) continue;
      // Knockdown switches away from the cast clip. Use the same-tick foot,
      // never a later pose or the target as a substitute for the missing tip.
      const tip = source.animation === "cast" ? source.staffTip : undefined;
      samples.push({ kind: "break", key: eventKey, depth: source.y,
        tip: tip ?? { x: source.x, y: source.y }, age: elapsed / 250 });
      continue;
    }
    const enemy = s.enemies?.find(e => e.id === event.targetId);
    const floor = enemy && floorFor(s, enemy.roomId);
    const point = event.targetPosition;
    if (!enemy || !floor || !point || !inside(floor, point)) continue;
    const tip = source && actor?.roomId === enemy.roomId &&
      cast?.releaseTick === tick && cast.targetId === enemy.id &&
      source.animation === "cast" ? source.castReleaseTip : undefined;
    const cue = inkCue(event, project, tip);
    if (cue?.kind !== "strike") continue;
    samples.push({ ...cue, key: eventKey, age: elapsed / duration, eventId: id,
      depth: source?.y ?? cue.impact.y, floor, point });
  }

  for (const state of s.tactics.actorStates) {
    const { actorId, cast } = state;
    if (!cast || cast.skillId !== "ink-strike" || state.weapon !== "staff" ||
        state.recovery || ended.has(actorId) || cast.phase !== "chanting") continue;
    const age = (time / tickMs - cast.startedTick) / (cast.releaseTick - cast.startedTick);
    if (!(age >= 0 && age < 1)) continue;
    const actor = s.actors.find(a => a.id === actorId);
    const pose = poses.find(p => p.id === actorId);
    const floor = actor && floorFor(s, actor.roomId);
    if (!actor || actor.hp <= 0 || !floor || !inside(floor, actor.worldPosition) ||
        pose?.animation !== "cast" || !pose.staffTip) continue;
    samples.push({ kind: "charge", tip: pose.staffTip, depth: pose.y, age,
      key: key(actorId, cast.startedTick) });
  }
  return samples;
}
