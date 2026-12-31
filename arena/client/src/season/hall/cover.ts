import { clamp, project, rise, type Furniture, type Point } from "./model.ts";

export type Cover = Furniture & {
  cover: string;
  size: [number, number, number];
};

export function isCover(f: Furniture): f is Cover {
  return (
    !!f.cover &&
    f.size?.length === 3 &&
    f.size.every((n) => Number.isFinite(n) && n > 0)
  );
}

// World-aligned bounds: x/y denote the centre of the footprint, z the sole.
export function bounds(f: Cover) {
  const [w, d, h] = f.size;
  return {
    x0: f.x - w / 2,
    x1: f.x + w / 2,
    y0: f.y - d / 2,
    y1: f.y + d / 2,
    top: f.z + h,
  };
}

// Looking down the +X,+Y diagonal, a foot beyond either front face
// cannot be hidden by this cupboard. Never fade for an actor on another deck.
export function behind(f: Cover, p: Point) {
  const b = bounds(f);
  return p.x < b.x1 && p.y < b.y1 && p.z >= f.z && p.z < b.top;
}

// A foot can round the short face before crossing the centre diagonal.
// Adjust its paint key only within a silhouette's reach, so rails and
// unrelated actors still participate in a single consistent depth sort.
export function actorDepth(p: Point, covers: Cover[]) {
  let depth = p.x + p.y;
  for (const f of covers) {
    const [w, d, h] = f.size;
    if (
      p.z < f.z ||
      p.z >= f.z + h ||
      Math.abs(p.x - p.y - (f.x - f.y)) > (w + d) / 2 + 800
    )
      continue;
    const middle = f.x + f.y;
    depth = behind(f, p)
      ? Math.min(depth, middle - 0.5)
      : Math.max(depth, middle + 0.5);
  }
  return depth;
}

export function opacity(f: Cover, actors: Point[]) {
  const center = project(f);
  const [w, d, h] = f.size;
  let alpha = 1;
  for (const p of actors) {
    if (!behind(f, p)) continue;
    const eye = project(p);
    const dx = Math.abs(eye.x - center.x) - (w + d) * 0.032;
    const gap = center.y - eye.y - h * rise - (w + d) * 0.016;
    const separation = Math.max(dx, gap);
    alpha = Math.min(alpha, clamp(0.26 + (separation + 20) / 65, 0.26, 1));
  }
  return alpha;
}
