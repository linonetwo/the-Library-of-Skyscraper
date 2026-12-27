import type { Point } from '../events';

// Two 3×2 sheets. The sole and gem coordinates are in unscaled cell pixels.
export const cell = { width: 480, height: 448, x: 240, y: 420, scale: .5 };
export const gems = [
  [319, 162], [322, 137], [402, 150], [470, 195], [437, 282], [328, 156],
] as const;

export function tipAt(foot: Point, pose: number) {
  const [x, y] = gems[pose];
  return {
    x: foot.x + (x - cell.x) * cell.scale,
    y: foot.y + (y - cell.y) * cell.scale,
  };
}

// Absolute beats, not accumulated deltas: dragging backwards samples the same cel.
// Both actors and the first brush stroke hold for 96 ms on contact.
const stop = .12;
export function inkPoses(time: number, interrupt: boolean, reduced: boolean) {
  const t = time - 2;
  if (t < 0) {
    const cast = reduced ? 1 : time < .46 ? 0 : time < 1.82 ? 1 : 2;
    return { cast, hit: 0, age: time / 2 };
  }
  if (interrupt) {
    const cast = reduced ? 0 : t < .13 ? 2 : t < .38 ? 1 : t < .85 ? 5 : 0;
    return { cast, hit: 0, age: t / 2 };
  }
  if (reduced) return { cast: t < 1 ? 3 : 0, hit: t < 1 ? 1 : 0, age: t / 2 };
  // Do not pull the wand back through the still-visible brush (age < .42).
  const cast = t < .34 ? 3 : t < .92 ? 4 : t < 1.36 ? 5 : 0;
  const hit = t < stop ? 1 : t < .31 ? 2 : t < .53 ? 3 : t < .86 ? 4 : t < 1.34 ? 5 : 0;
  return { cast, hit, age: Math.max(0, t - stop) / (2 - stop) };
}
