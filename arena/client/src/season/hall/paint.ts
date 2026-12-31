import { columns, rails, section, stairs, walls } from "./architecture";
import { type Art, type Brush } from "./art";
import { floor } from "./floor";
import { clamp, project, type HallView, type Point } from "./model";
import { actor, furnishing } from "./sprites";

export type Camera = {
  focus: Point;
  scale: number;
  player: string;
  following?: string;
};

export function paint(c: Brush, art: Art, v: HallView, camera: Camera) {
  const { focus, scale, player, following } = camera;
  const { width, height, clientWidth, clientHeight } = c.canvas;
  const eye = project(focus);
  const active = Math.floor(focus.z / v.storey);
  c.resetTransform();
  c.clearRect(0, 0, width, height);
  c.scale(width / clientWidth, height / clientHeight);
  c.translate(clientWidth / 2, clientHeight / 2);
  c.scale(scale, scale);
  c.translate(-eye.x, -eye.y);

  for (let level = 0; level <= active; level++) {
    const z = level * v.storey;
    section(c, v, level);
    floor(c, art, v, level);
    if (level === active) walls(c, v, level);
    const up = v.stairs[level];
    if (up) stairs(c, up, z, v.storey);
    const queue: { p: Point; run: () => void; height: number }[] = [];
    rails(v, level, (p, run) => queue.push({ p, run, height: 80 }), c);
    for (const f of v.furniture) {
      if (f.z === z)
        queue.push({ p: f, run: () => furnishing(c, art, f), height: 215 });
    }
    for (const a of v.actors) {
      if (Math.floor(a.z / v.storey) === level)
        queue.push({
          p: a,
          run: () => actor(c, art, a, a.owner === player, a.id === following),
          height: 0,
        });
    }
    queue.sort(({ p: a }, { p: b }) => a.x + a.y - b.x - b.y);
    for (const item of queue) {
      const point = project(item.p);
      const dx = Math.abs(point.x - eye.x),
        dy = point.y - eye.y;
      if (
        dx > clientWidth / (2 * scale) + 210 ||
        Math.abs(dy) > clientHeight / (2 * scale) + 250
      )
        continue;
      // Peel foreground spans near the focus, without clipping a whole rail
      // or moving any authoritative foot position.
      if (
        level === active &&
        item.height &&
        dy >= -6 &&
        dy < item.height &&
        (following || item.height > 80)
      )
        c.globalAlpha = clamp((dx - 26) / 100, 0.26, 1);
      item.run();
      c.globalAlpha = 1;
    }
    if (level < active) {
      columns(c, v, level);
      c.save();
      c.resetTransform();
      c.fillStyle = "#09112186";
      c.fillRect(0, 0, width, height);
      c.restore();
    }
  }
  c.resetTransform();
}
