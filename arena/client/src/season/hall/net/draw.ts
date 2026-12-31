import { line, type Brush } from "../art";
import type { Ink } from "../ink/marks";
import type { HallView, Point } from "../model";
import { tile } from "../tiles";
import { bindings, tension } from "./field";

// In floor millimetres: four short cables draw the knots towards the
// displayed feet. Keep the centre clear for the boots and contact shadow.
function cinch(c: Brush, p: Point, t: number) {
  const width = 360 + 340 * (1 - Math.min(1, t * 1.8)) ** 2;
  c.save();
  c.translate(p.x, p.y);
  for (let i = 0; i < 4; i++) {
    c.rotate(Math.PI / 2);
    line(
      c,
      "#172938",
      76,
      -width,
      width,
      width,
      width,
      width + 224,
      width + 224,
    );
    line(
      c,
      "#ffdb79",
      30,
      -width,
      width,
      width,
      width,
      width + 224,
      width + 224,
    );
    c.fillStyle = "#fff7cd";
    c.fillRect(width - 48, width - 48, 96, 96);
  }
  c.restore();
}

export function drawNets(c: Brush, view: HallView, level: number, ink: Ink) {
  const state = ink.weave;
  if (!state?.fields.length) return;
  const bound = new Set<string>();
  for (const net of state.fields) {
    const { center, radius, polygon } = net;
    if (center.z !== level * view.storey) continue;
    const age = tension(net, ink.time, ink.reduced);
    if (age === undefined) continue;
    // Intersect the hall's existing slab/bridge clip with the server's
    // connected footprint. Everything, including fallback and knots, stays inside.
    c.save();
    c.beginPath();
    c.moveTo(polygon[0].x, polygon[0].y);
    for (const p of polygon) c.lineTo(p.x, p.y);
    c.closePath();
    c.clip();
    c.lineWidth = 30;
    c.strokeStyle = "#8be6cd91";
    c.globalAlpha *= Math.min(1, (1 - age) * 4);
    c.stroke();
    c.save();
    c.translate(center.x, center.y);
    if (!tile(c, "slow-net", 0, age, radius, radius)) {
      for (let i = -3; i <= 3; i++) {
        const x = (i * radius) / 4;
        line(c, "#9ff0cedb", 24, x, -radius, x, radius);
        line(c, "#ffc871ad", 24, -radius, x, radius, x);
      }
    }
    c.restore();
    for (const p of bindings(net, view.actors)) {
      if (bound.has(p.id)) continue;
      bound.add(p.id);
      cinch(
        c,
        p,
        ink.reduced || !state.entering.has(p.id) ? 1 : ink.time - view.tick,
      );
    }
    c.restore();
  }
}
