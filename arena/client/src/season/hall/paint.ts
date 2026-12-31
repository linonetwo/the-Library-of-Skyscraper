import { columns, rails, section, stairs, walls } from "./architecture";
import { line, plane, type Art, type Brush } from "./art";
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
  const progress = focus.z / v.storey - active;
  c.resetTransform();
  c.clearRect(0, 0, width, height);
  c.scale(width / clientWidth, height / clientHeight);
  c.translate(clientWidth / 2, clientHeight / 2);
  c.scale(scale, scale);
  c.translate(-eye.x, -eye.y);

  const stair = v.stairs[active];
  const climbing = progress > 0 && !!stair;
  function layer(c: Brush, level: number) {
    const z = level * v.storey;
    section(c, v, level);
    floor(c, art, v, level);
    if (level >= active) walls(c, v, level);
    const up = v.stairs[level];
    if (up) stairs(c, art, up, z, v.storey);
    const queue: { p: Point; run: () => void; height: number }[] = [];
    rails(v, level, (p, run) => queue.push({ p, run, height: 80 }), c);
    for (const f of v.furniture) {
      if (f.z === z)
        queue.push({
          p: f,
          run: () => furnishing(c, art, f, v.depth),
          height: 215,
        });
    }
    for (const a of v.actors) {
      if (
        Math.floor(a.z / v.storey) === level &&
        !(level === active && climbing && a.surface === "stair")
      )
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
        dy >= -30 &&
        dy < item.height + 40 &&
        (following || item.height > 80)
      )
        c.globalAlpha = clamp(
          Math.max((dx - 32) / 180, (dy - item.height) / 40, -dy / 30),
          0.42,
          1,
        );
      item.run();
      c.globalAlpha = 1;
    }
  }
  for (let level = 0; level <= active; level++) {
    layer(c, level);
    if (level < active) {
      columns(c, v, level);
      c.save();
      c.resetTransform();
      c.fillStyle = "#09112198";
      c.fillRect(0, 0, width, height);
      c.restore();
    }
  }
  // Keep the landing end of the upper slab and progressively expose the
  // far gallery. Clip the whole layer (railings and props included) in
  // world space, never a translucent copy through the party. The overhead
  // bridge is absent entirely on the ground floor.
  if (climbing) {
    const z = (active + 1) * v.storey;
    const cutY = stair.y[1] + Math.max(0, 0.38 - progress) * v.depth;
    const cutX =
      stair.x[0] -
      Math.max(0, 0.6 - progress) * v.width +
      Math.max(0, progress - 0.74) ** 2 * 16 * v.width;
    c.save();
    const transform = c.getTransform();
    plane(c, z);
    c.beginPath();
    c.rect(-v.width, cutY, 3 * v.width, 2 * v.depth);
    c.rect(-v.width, -v.depth, v.width + cutX, v.depth + cutY);
    c.clip();
    c.setTransform(transform);
    c.save();
    c.resetTransform();
    c.fillStyle = "#09112198";
    c.fillRect(0, 0, width, height);
    c.restore();
    layer(c, active + 1);
    c.restore();
    if (cutX < stair.x[1] && cutY === stair.y[1]) {
      const a = project({ x: stair.x[1], y: cutY, z });
      const b = project({ x: v.width, y: cutY, z });
      line(c, "#c49561", 2, a.x, a.y, b.x, b.y);
    }
    const party = v.actors.filter(
      (a) => a.surface === "stair" && Math.floor(a.z / v.storey) === active,
    );
    party.sort((a, b) => a.x + a.y - b.x - b.y);
    for (const a of party)
      actor(c, art, a, a.owner === player, a.id === following);
  }
  c.resetTransform();
}
