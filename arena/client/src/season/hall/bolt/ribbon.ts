import { project, rise, type HallView } from "../model.ts";
import type { Flight } from "./segments.ts";

// Offsets are relative to the interpolated head, in world mm. Invert
// model.project at constant Z only for the transverse feather width.
export function ribbon(f: Flight, view: HallView) {
  const { from, to } = f.cue.segment!;
  const a = project(from),
    b = project(to);
  const length = Math.hypot(a.x - b.x, a.y - b.y);
  const dx = length ? (a.x - b.x) / length : 1;
  const dy = length ? (a.y - b.y) / length : 0;
  const flying = f.phase === "flight";
  const range = flying ? Math.min(82, f.t * length) : 51;
  const vertices: number[] = [];
  for (const s of [flying ? 0 : -range, range]) {
    for (const t of [-1, 1]) {
      const w = t * (flying ? 20 : range);
      const x = s * dx - w * dy,
        y = s * dy + w * dx;
      let z = 0;
      if (flying && length) z = (s * (from.z - to.z)) / length;
      if (f.phase === "break" && f.cue.impactSurface?.startsWith("stair:")) {
        const stair = view.stairs[Number(f.cue.impactSurface.slice(-1))];
        const slope = view.storey / (stair.y[1] - stair.y[0]);
        z = ((y - x * 0.5) * slope) / (0.064 - rise * slope);
      }
      const along = (y + z * rise) / 0.064;
      vertices.push(along + x / 0.128, along - x / 0.128, z, s, w);
    }
  }
  return new Float32Array(vertices);
}
