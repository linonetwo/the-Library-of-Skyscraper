import type { Brush } from "../art";
import { tile } from "../tiles";

export function pigment(
  c: Brush,
  phase: number,
  age: number,
  w: number,
  h = w,
) {
  if (tile(c, "ink-strike", phase, age, w, h) || phase === 2) return;
  c.save();
  c.scale(1, h / w);
  c.rotate(Math.PI / 4);
  c.strokeStyle = "#ffce79";
  c.lineWidth = 3;
  if (phase === 1) c.setLineDash([w / 3, w / 4]);
  c.strokeRect(-w / 2, -w / 2, w, w);
  c.restore();
}
