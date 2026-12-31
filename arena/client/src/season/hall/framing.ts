import {
  clamp,
  pan,
  project,
  type Actor,
  type HallView,
  type Point,
} from "./model.ts";

// Group only the visible members of one squad. An approaching enemy must
// never pull the camera, nor scale down the followed character.
function proximity(a: Actor, b: Actor) {
  if (a.owner !== b.owner || a.id === b.id) return 0;
  return clamp(
    (1650 - Math.hypot(a.x - b.x, a.y - b.y, 2 * (a.z - b.z))) / 900,
    0,
    1,
  );
}

export function framing(v: HallView, actors: Actor[], a: Actor): Point {
  let weight = 1,
    x = a.x,
    y = a.y;
  for (const other of actors) {
    const w = proximity(a, other) * 0.72;
    weight += w;
    x += w * other.x;
    y += w * other.y;
  }
  // Aim between the feet and the eye line. Keep z on the followed support:
  // averaging heights would advance a stair cut before the actual landing.
  return pan(v, { x: x / weight, y: y / weight, z: a.z }, 0, -52);
}

// A camera zoom alone magnifies both body width and lane separation.
// Ease compact silhouettes around the exact projected sole, never relocate
// the actor. Each squad has at most three members.
export function bodySizes(actors: Actor[]) {
  const groups = new Map<string, Actor[]>();
  for (const a of actors) {
    const group = groups.get(a.owner) ?? [];
    group.push(a);
    groups.set(a.owner, group);
  }
  const sizes = new Map<string, number>();
  for (const group of groups.values()) {
    for (const a of group) {
      const p = project(a);
      let overlap = 0;
      for (const other of group) {
        const dx = Math.abs(p.x - project(other).x);
        overlap = Math.max(
          overlap,
          proximity(a, other) * clamp((76 - dx) / 35, 0, 1),
        );
      }
      sizes.set(a.id, 1 - 0.18 * overlap);
    }
  }
  return sizes;
}
