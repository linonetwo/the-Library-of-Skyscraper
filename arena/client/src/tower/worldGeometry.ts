import type { Point3Milli, Run, Surface, TowerMap } from './mapTypes.ts';

export type Ray = { origin: Point3Milli; direction: Point3Milli };
export type Hit = { kind: 'surface' | 'solid'; id: string; point: Point3Milli; t: number };
type Box = { min: Point3Milli; max: Point3Milli };
// Contract IDs are ASCII semantic keys; compare code units, never locale collation.
const compareId = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;
const at = (ray: Ray, t: number): Point3Milli => ({
  x: ray.origin.x + t * ray.direction.x,
  y: ray.origin.y + t * ray.direction.y,
  z: ray.origin.z + t * ray.direction.z,
});
function runBox(run: Run, surface: Surface): Box {
  return { min: { x: run.uMin * 1000 - 500, y: run.v * 1000 - 500,
    z: surface.plane.z - surface.thickness },
  max: { x: run.uMax * 1000 - 500, y: run.v * 1000 + 500, z: surface.plane.z } };
}
/** Half-open XY cells; slab top is included. Tangential contacts have no volume. */
function boxEntry(ray: Ray, box: Box): number | undefined {
  let near = -Infinity, far = Infinity;
  for (const axis of ['x', 'y', 'z'] as const) {
    const o = ray.origin[axis], d = ray.direction[axis];
    if (d === 0) {
      if (o < box.min[axis] || (axis === 'z' ? o > box.max[axis] : o >= box.max[axis])) return;
    } else {
      const a = (box.min[axis] - o) / d, b = (box.max[axis] - o) / d;
      near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b));
    }
  }
  if (far <= Math.max(near, 0)) return;
  return Math.max(near, 0);
}
/** Pure geometry only: callers must provide authorized geometry and apply texel/cutaway rules.
 * Omitted surface IDs implement geometry filtering, never visibility authorization. */
export function traceGeometry(map: TowerMap, ray: Ray, mask = 1,
  omitted: ReadonlySet<string> = new Set()): Hit[] {
  const hits: Hit[] = [];
  for (const s of map.surfaces) {
    if (!(s.sightMask & mask) || omitted.has(s.id)) continue;
    let nearest = Infinity;
    for (const r of s.cellsOrStrip) nearest = Math.min(nearest, boxEntry(ray, runBox(r, s)) ?? Infinity);
    if (nearest !== Infinity) hits.push({ kind: 'surface', id: s.id, point: at(ray, nearest), t: nearest });
  }
  for (const s of map.solids) {
    if (!(s.sightMask & mask) || omitted.has(s.id)) continue;
    const t = boxEntry(ray, { min: { x: s.shape.xMin, y: s.shape.yMin, z: s.zRange.min },
      max: { x: s.shape.xMax, y: s.shape.yMax, z: s.zRange.max } });
    if (t !== undefined) hits.push({ kind: 'solid', id: s.id, point: at(ray, t), t });
  }
  return hits.sort((a, b) => a.t - b.t || compareId(a.id, b.id));
}
export function traceSight(map: TowerMap, eye: Point3Milli, target: Point3Milli): boolean {
  const direction = { x: target.x - eye.x, y: target.y - eye.y, z: target.z - eye.z };
  return !traceGeometry(map, { origin: eye, direction }).some(h => h.t < 1);
}
/** Exact standing anchor query, not gravity or a nearest-floor fallback. */
export function supportAt(map: TowerMap, point: Point3Milli, previousSurface?: string): Surface | undefined {
  return map.surfaces.filter(s => s.walkMask && s.plane.z === point.z &&
    s.cellsOrStrip.some(r => point.x >= r.uMin * 1000 - 500 && point.x < r.uMax * 1000 - 500 &&
      point.y >= r.v * 1000 - 500 && point.y < r.v * 1000 + 500))
    .sort((a, b) => Number(b.id === previousSurface) - Number(a.id === previousSurface) || compareId(a.id, b.id))[0];
}
/** Contract orthographic ray: screen coordinates in px, world coordinates in mm. */
export function screenRay(sx: number, sy: number, startZ: number): Ray {
  return { origin: { x: (sy + 78.384 * startZ / 1000) / 64 * 1000 + sx / 128 * 1000,
    y: (sy + 78.384 * startZ / 1000) / 64 * 1000 - sx / 128 * 1000, z: startZ },
  direction: { x: -78.384 / 64, y: -78.384 / 64, z: -1 } };
}
