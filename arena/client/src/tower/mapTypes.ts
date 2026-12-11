import fixture from '../../../shared/tower-map/fixture-well.json' with { type: 'json' };

/** M0 horizontal/box subset. All world coordinates and thicknesses are integer mm.
 * Room footprints describe ownership; only surfaces provide support. */
export type TowerMap = typeof fixture;
export type Point3Milli = { x: number; y: number; z: number };
export type Surface = TowerMap['surfaces'][number];
export type Run = Surface['cellsOrStrip'][number];
export type Solid = TowerMap['solids'][number];
/** The actual shared JSON consumed by queries and future scene construction. */
export const wellFixture: TowerMap = fixture;
