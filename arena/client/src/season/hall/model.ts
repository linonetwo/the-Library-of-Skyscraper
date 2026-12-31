import type { HitEvent } from "./combat";
import type { Cue } from "./ink/cues";
import type { BlinkCue } from "./blink/cues";
import type { Net } from "./net/field";
import type { BoltCue } from "./bolt/cues";
export type Rect = { x: [number, number]; y: [number, number] };
export type Point = { x: number; y: number; z: number };
export type Actor = Point & {
  id: string;
  owner: string;
  role: string;
  hp: number;
  state: string;
  surface?: "floor" | "stair" | "bridge";
};
export type Furniture = Point & {
  kind: "Archive" | "WritingDesk" | "Settle" | "SteamWall" | "Lamp";
  lit: boolean;
  cover?: string;
  size?: [number, number, number];
};
export type HallView = {
  roomId: string;
  tick: number;
  version: "atrium-v1";
  layoutId: string;
  width: number;
  depth: number;
  storey: number;
  well: Rect;
  bridge: Rect;
  stairs: [Rect, Rect];
  vent: Rect;
  floors: {
    floor: number;
    zone: "fixed" | "start" | "explore";
    kind: string;
    floorHalfSize: number;
  }[];
  furniture: Furniture[];
  actors: Actor[];
  events?: HitEvent[];
  casts?: (Cue | BlinkCue | NetCue | BoltCue)[];
  nets?: Net[];
};
export type NetCue = Omit<BlinkCue, "skillId"> & { skillId: "slow-net" };

// Wire and camera coordinates stay in mm. The library atlas uses a 128 × 64
// diamond per metre, with vertical scale sqrt(64² + 64² - 32² - 32²).
export const rise = Math.sqrt(6144) / 1000;
export const bodyHeight = (role: string) =>
  (role === "guard" ? 1850 : role === "scout" ? 1740 : 1800) * rise;
export function project({ x, y, z }: Point) {
  return { x: (x - y) * 0.064, y: (x + y) * 0.032 - z * rise };
}
export const center = (v: HallView, floor: number): Point => ({
  x: v.width / 2,
  y: v.depth / 2,
  z: floor * v.storey,
});
export const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));
export function pan(v: HallView, p: Point, dx: number, dy: number): Point {
  return {
    x: clamp(p.x + dx / 0.128 + dy / 0.064, 0, v.width),
    y: clamp(p.y - dx / 0.128 + dy / 0.064, 0, v.depth),
    z: p.z,
  };
}
export function firstFocus(v: HallView, player: string) {
  return v.actors.find((a) => a.owner === player && a.hp > 0);
}
export function holes(v: HallView, floor: number): Rect[] {
  return floor ? [v.well, v.stairs[floor - 1], v.vent] : [];
}
