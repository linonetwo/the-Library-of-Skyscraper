import { bounds, isCover } from "../cover.ts";
import {
  holes,
  project,
  rise,
  type HallView,
  type Point,
  type Rect,
} from "../model.ts";

// World vertices, not a collision test. Use the hall's exposed solids and
// holes exactly as floor.ts does. Only the +X/+Y faces can face this camera.
export function solids(v: HallView, level: number) {
  const vertices: number[] = [];
  function quad(a: Point, b: Point, c: Point, d: Point) {
    for (const p of [a, b, c, c, d, a]) vertices.push(p.x, p.y, p.z);
  }
  function plate(
    { x: [x, X], y: [y, Y] }: Rect,
    z: number,
    top = z,
    thickness = 200,
  ) {
    const a = { x, y, z },
      b = { x: X, y, z },
      c = { x: X, y: Y, z: top },
      d = { x, y: Y, z: top };
    quad(a, b, c, d);
    const under = (p: Point) => ({ ...p, z: p.z - thickness });
    quad(b, c, under(c), under(b));
    quad(c, d, under(d), under(c));
  }
  const z = level * v.storey;
  const gaps = holes(v, level);
  const edges = (axis: "x" | "y", end: number) =>
    [...new Set([0, end, ...gaps.flatMap((g) => g[axis])])].sort(
      (a, b) => a - b,
    );
  const xs = edges("x", v.width),
    ys = edges("y", v.depth);
  for (let i = 1; i < xs.length; i++)
    for (let j = 1; j < ys.length; j++) {
      const x = xs[i - 1],
        y = ys[j - 1];
      if (
        !gaps.some(
          (g) => x >= g.x[0] && x < g.x[1] && y >= g.y[0] && y < g.y[1],
        )
      )
        plate({ x: [x, xs[i]], y: [y, ys[j]] }, z);
    }
  if (level === 1) plate(v.bridge, z);
  if (level) plate(v.vent, z);
  if (v.stairs[level]) plate(v.stairs[level], z, z + v.storey);
  for (const f of v.furniture)
    if (f.z === z && isCover(f)) {
      const b = bounds(f);
      plate({ x: [b.x0, b.x1], y: [b.y0, b.y1] }, b.top, b.top, b.top - z);
    }
  return new Float32Array(vertices);
}

export type Piece = {
  image: HTMLImageElement | HTMLCanvasElement;
  vertices: Float32Array;
};
export type Cut = { x: number; y: number; z: number };

// Replay each real cel crop (including walking legs, mirror, lean and crowd
// scale) on a vertical billboard through its foot. Transparent texels never
// write depth. Do not include the soft contact shadow, HP or selection badge.
export function silhouettes(camera: DOMMatrix) {
  const inverse = camera.inverse();
  const pieces: Piece[] = [];
  const railings: number[] = [];
  function rail(a: Point, b?: Point) {
    // Match the opaque brass spans and uprights emitted by architecture.ts;
    // the space between them is not a wall. The 7px posts face the camera.
    function strip(p: Point, q: Point, lo: number, hi: number) {
      for (const [t, z] of [
        [0, lo],
        [1, lo],
        [1, hi],
        [1, hi],
        [0, hi],
        [0, lo],
      ]) {
        const v = t ? q : p;
        railings.push(v.x, v.y, v.z + z / rise);
      }
    }
    if (!b) {
      const d = 3.5 / 0.128;
      strip(
        { x: a.x - d, y: a.y + d, z: a.z },
        { x: a.x + d, y: a.y - d, z: a.z },
        0,
        78,
      );
    } else {
      for (const h of [22, 71]) strip(a, b, h - 4.5, h + 4.5);
    }
  }
  function record(
    actor: Point,
    image: Piece["image"],
    matrix: DOMMatrix,
    [sx, sy, sw, sh, dx, dy, dw, dh]: number[],
  ) {
    const local = inverse.multiply(matrix);
    const foot = project(actor);
    const vertices: number[] = [];
    for (const [u, v] of [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ]) {
      const p = local.transformPoint({ x: dx + u * dw, y: dy + v * dh });
      const side = (p.x - foot.x) / 0.128;
      vertices.push(
        actor.x + side,
        actor.y - side,
        actor.z + (foot.y - p.y) / rise,
        (sx + u * sw) / image.width,
        (sy + v * sh) / image.height,
      );
    }
    pieces.push({ image, vertices: new Float32Array(vertices) });
  }
  return { pieces, record, rail, railings };
}
