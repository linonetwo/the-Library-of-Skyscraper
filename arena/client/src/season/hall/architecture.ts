import { line, path, plane, type Brush } from "./art";
import { project, rise, type HallView, type Point, type Rect } from "./model";

export function section(c: Brush, v: HallView, level: number) {
  const z = level * v.storey;
  function face(x: number, y: number, ex: number, ey: number) {
    const a = project({ x, y, z }),
      b = project({ x: ex, y: ey, z });
    const slope = (b.y - a.y) / (b.x - a.x);
    const w = Math.abs(b.x - a.x);
    c.save();
    c.transform(Math.sign(b.x - a.x), Math.abs(slope), 0, 1, a.x, a.y);
    c.fillStyle = slope > 0 ? "#412934" : "#201e2b";
    c.fillRect(0, 0, w, 21);
    for (const h of [3, 16])
      line(c, h === 3 ? "#e8b969" : "#865639", 2, 0, h, w, h);
    for (let x = 32; x < w; x += 64) {
      c.fillStyle = "#d69957";
      c.fillRect(x - 2, 8, 4, 4);
    }
    c.restore();
  }
  face(0, v.depth, v.width, v.depth);
  face(v.width, 0, v.width, v.depth);
  if (!level) return;
  const { well, bridge } = v;
  for (const r of [well, v.stairs[level - 1]]) {
    face(r.x[0], r.y[0], r.x[1], r.y[0]);
    face(r.x[0], r.y[0], r.x[0], r.y[1]);
  }
  if (level === 1) face(bridge.x[0], bridge.y[1], bridge.x[1], bridge.y[1]);
}

// Trim the exposed ends of the storey below the current cut.
export function columns(c: Brush, v: HallView, level: number) {
  const height = v.storey * rise;
  const post = (x: number, y: number) => {
    const p = project({ x, y, z: level * v.storey });
    c.save();
    c.translate(p.x, p.y);
    c.fillStyle = "#412431";
    c.fillRect(-16, -height, 32, height);
    for (const dx of [-12, -5, 5, 12])
      line(c, "#925138", 4, dx, 0, dx, -height);
    for (const y of [0, -42, -height + 52, -height + 22]) {
      line(c, "#211923", 15, -22, y, 22, y);
      line(c, "#d59856", 5, -22, y - 3, 22, y - 3);
    }
    c.restore();
  };
  for (const x of [0, v.width / 3, (2 * v.width) / 3, v.width])
    post(x, v.depth);
  for (const y of [0, v.depth / 3, (2 * v.depth) / 3]) post(v.width, y);
}

// Only the two far walls survive the section. Draw each elevation in local
// coordinates, with the same foreshortening as the floor underneath it.
export function walls(c: Brush, v: HallView, level: number) {
  const h = v.storey * rise * 0.91;
  for (const side of [1, -1]) {
    c.save();
    c.transform(side, 0.5, 0, 1, 0, -level * v.storey * rise);
    const length = (side === 1 ? v.width : v.depth) * 0.064;
    const count = Math.ceil(length / 192);
    const bay = length / count;
    c.fillStyle = "#241c24";
    c.fillRect(0, -h, length, h);
    const glass = c.createLinearGradient(0, -h, 0, -52);
    glass.addColorStop(0, "#284254");
    glass.addColorStop(0.38, "#7aa4a2");
    glass.addColorStop(1, "#253040");
    for (let i = 0; i < count; i++) {
      c.save();
      c.translate((i + 0.5) * bay, 0);
      const r = bay * 0.36;
      c.beginPath();
      c.arc(0, -h + r + 35, r, Math.PI, 2 * Math.PI);
      c.lineTo(r, -60);
      c.lineTo(-r, -60);
      c.closePath();
      c.fillStyle = glass;
      c.fill();
      c.strokeStyle = "#bc8953";
      c.lineWidth = 6;
      c.stroke();
      for (const x of [-r / 2, 0, r / 2])
        line(c, "#3a2e32", 6, x, -h + 44, x, -60);
      for (const y of [-h + r + 35, -140, -60])
        line(c, "#453637", 7, -r, y, r, y);
      line(c, "#684535", 20, -bay / 2, 0, -bay / 2, -h);
      line(c, "#daa95e", 3, -bay / 2 + 6, 0, -bay / 2 + 6, -h);
      c.restore();
    }
    for (const y of [-h, -h + 12, -44, -8])
      line(c, "#a97746", 6, 0, y, length, y);
    c.restore();
  }
}

export function stairs(c: Brush, r: Rect, z: number, storey: number) {
  const n = Math.ceil(storey / 200);
  const dy = (r.y[1] - r.y[0]) / n;
  for (let i = 0; i < n; i++) {
    const y = r.y[0] + dy * i;
    const top = z + (storey * (i + 1)) / n;
    const a = project({ x: r.x[1], y, z: top });
    const b = project({ x: r.x[1], y: y + dy, z: top });
    path(c, a.x, a.y, b.x, b.y, b.x, b.y + 25, a.x, a.y + 25);
    c.fillStyle = "#41292b";
    c.fill();
    c.save();
    plane(c, top);
    c.fillStyle = "#866250";
    c.fillRect(r.x[0], y, r.x[1] - r.x[0], dy + 6);
    line(c, "#e4b978", 34, r.x[0], y, r.x[1], y);
    c.restore();
  }
}

// Break railings into spans so they sort with people, rather than treating
// an entire side of the well as a single foreground object.
export function rails(
  v: HallView,
  level: number,
  add: (p: Point, paint: () => void) => void,
  c: Brush,
) {
  const z = level * v.storey;
  function rail(x: number, y: number, endX: number, endY: number, dz = 0) {
    const n = Math.ceil(Math.hypot(endX - x, endY - y) / 1000);
    const at = (t: number) => ({
      x: x + t * (endX - x),
      y: y + t * (endY - y),
      z: z + dz * t,
    });
    for (let i = 0; i < n; i++) {
      const a = project(at(i / n)),
        b = project(at((i + 1) / n));
      add(at((i + 0.5) / n), () => {
        for (const p of [a, b]) {
          line(c, "#34242a", 7, p.x, p.y, p.x, p.y - 76);
          line(c, "#edb765", 2, p.x - 1, p.y, p.x - 1, p.y - 78);
          line(c, "#b37a3e", 12, p.x, p.y, p.x, p.y - 9);
        }
        for (const d of [22, 71]) {
          line(c, "#261f29", 9, a.x, a.y - d, b.x, b.y - d);
          line(c, "#e6af65", 3, a.x, a.y - d - 2, b.x, b.y - d - 2);
        }
        const x = (a.x + b.x) / 2,
          y = (a.y + b.y) / 2 - 46;
        line(
          c,
          "#875630",
          3,
          a.x,
          a.y - 46,
          x - 10,
          y,
          x,
          y - 17,
          x + 10,
          y,
          b.x,
          b.y - 46,
        );
        line(c, "#e9b16d", 2, x - 10, y, x, y + 17, x + 10, y);
      });
    }
  }
  const up = v.stairs[level];
  if (up) for (const x of up.x) rail(x, up.y[0], x, up.y[1], v.storey);
  if (!level) return;
  const { well, bridge } = v;
  for (const y of well.y) rail(well.x[0], y, well.x[1], y);
  for (const x of well.x) {
    if (level === 1) {
      rail(x, well.y[0], x, bridge.y[0]);
      rail(x, bridge.y[1], x, well.y[1]);
    } else rail(x, well.y[0], x, well.y[1]);
  }
  if (level === 1)
    for (const y of bridge.y) rail(bridge.x[0], y, bridge.x[1], y);
  const down = v.stairs[level - 1];
  for (const x of down.x) rail(x, down.y[0], x, down.y[1]);
  rail(down.x[0], down.y[0], down.x[1], down.y[0]);
}
