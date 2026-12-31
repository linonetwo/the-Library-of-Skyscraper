import { glow, line, path, plane, rect, type Art, type Brush } from "./art";
import { holes, type HallView } from "./model";
import { seals, type Ink } from "./ink/marks";
import { drawNets } from "./net/draw";
import { inlay, bridgeTrim, stoneJoints } from "./inlay";

const brass = "#cd9d56";

// A compass inlaid in the rally point, in the same plane as the stone.
function compass(c: Brush, art: Art) {
  function ring(radius: number, color: string, width: number) {
    c.beginPath();
    c.arc(0, 0, radius, 0, Math.PI * 2);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  }
  ring(4430, "#252027", 120);
  c.fillStyle = art.stone("jade");
  c.fill();
  ring(4090, brass, 36);
  ring(4380, "#f0ca7d", 34);
  ring(3820, "#191822", 60);
  ring(3655, "#b78e55", 21);
  c.fillStyle = art.stone("sandstone");
  c.fill();
  ring(3710, brass, 20);
  ring(2560, "#273638", 70);
  ring(2240, "#e0b975", 18);
  c.save();
  for (let i = 0; i < 96; i++) {
    const major = i % 4 === 0;
    line(
      c,
      major ? "#ffeaa5" : brass,
      major ? 34 : 15,
      0,
      4130,
      0,
      major ? 4330 : 4240,
    );
    if (major) {
      path(c, 0, 3760, 130, 3940, 0, 4070, -130, 3940);
      c.fillStyle = brass;
      c.fill();
    }
    c.rotate(Math.PI / 48);
  }
  for (let i = 0; i < 8; i++) {
    c.save();
    c.rotate(Math.PI / 8);
    path(c, 0, 3180, -205, 2750, 0, 1790, 205, 2750);
    c.fillStyle = "#5945379c";
    c.fill();
    path(c, 0, 3080, -132, 2740, 0, 2100, 132, 2740);
    c.fillStyle = "#cca36baa";
    c.fill();
    c.restore();
    const length = i % 2 ? 2970 : 3630;
    path(c, 0, length, -580, 1390, 0, 0, 580, 1390);
    c.fillStyle = "#263d42";
    c.fill();
    c.closePath();
    c.strokeStyle = brass;
    c.lineWidth = 38;
    c.stroke();
    path(c, 0, length - 80, 0, 930, 520, 1390);
    c.fillStyle = "#d2aa6c";
    c.fill();
    c.rotate(Math.PI / 4);
  }
  c.restore();
  ring(960, brass, 55);
  c.fillStyle = art.stone("jade");
  c.fill();
  ring(800, brass, 14);
}

export function floor(
  c: Brush,
  art: Art,
  v: HallView,
  level: number,
  ink?: Ink,
) {
  const { width, depth, storey, well, bridge, vent } = v;
  const camera = ink && c.getTransform();
  c.save();
  plane(c, level * storey);
  c.beginPath();
  c.rect(0, 0, width, depth);
  for (const hole of holes(v, level)) rect(c, hole);
  if (level === 1) rect(c, bridge);
  c.clip("evenodd");
  const theme = v.floors.find((f) => f.floor === level)?.kind;
  c.fillStyle = art.stone(theme === "energy" ? "sandstone" : "limestone");
  c.fillRect(0, 0, width, depth);
  c.fillStyle = art.stone("timber");
  c.fillRect(0, 0, width, well.y[0]);
  c.fillRect(0, well.y[1], width, depth - well.y[1]);
  // Border the actual timber aisles and the stair aprons, rather than
  // repeating high-contrast checkerboard squares through the entire room.
  for (const [edge, side] of [
    [well.y[0], -1],
    [well.y[1], 1],
  ]) {
    for (const d of [160, 270])
      line(c, brass, 23, 0, edge + d * side, width, edge + d * side);
  }
  for (const [index, s] of v.stairs.entries()) {
    if (level !== index && level !== index + 1) continue;
    c.lineWidth = 150;
    c.strokeStyle = "#3d3430";
    c.strokeRect(
      s.x[0] - 80,
      s.y[0] - 80,
      s.x[1] - s.x[0] + 160,
      s.y[1] - s.y[0] + 160,
    );
    c.lineWidth = 25;
    c.strokeStyle = brass;
    c.strokeRect(
      s.x[0] - 90,
      s.y[0] - 90,
      s.x[1] - s.x[0] + 180,
      s.y[1] - s.y[0] + 180,
    );
  }
  function trim(inset: number, color: string, size: number) {
    c.strokeStyle = color;
    c.lineWidth = size;
    c.strokeRect(
      well.x[0] + inset,
      well.y[0] + inset,
      well.x[1] - well.x[0] - inset * 2,
      well.y[1] - well.y[0] - inset * 2,
    );
  }
  if (!level) {
    c.fillStyle = art.stone("travertine");
    c.fillRect(
      well.x[0],
      well.y[0],
      well.x[1] - well.x[0],
      well.y[1] - well.y[0],
    );
  }
  c.save();
  c.beginPath();
  c.rect(0, well.y[0], width, well.y[1] - well.y[0]);
  c.clip();
  stoneJoints(c, width, depth);
  c.restore();
  trim(-580, "#253238", 1160);
  for (const d of [-1080, -920, -100]) trim(d, brass, 30);
  const runner = (start: number, end: number, length: number) => {
    c.fillStyle = art.stone(theme === "habitat" ? "slate" : "jade");
    c.fillRect(0, start, length, end - start);
    for (const y of [start + 70, start + 200, end - 70, end - 200]) {
      line(c, brass, 26, 0, y, length, y);
    }
    for (let x = 1000; x < length; x += 2000) {
      for (const y of [start + 135, end - 135]) {
        path(c, x - 100, y, x, y - 89, x + 100, y, x, y + 89);
        c.fillStyle = "#f9cf87";
        c.fill();
      }
    }
  };
  if (!level) {
    c.save();
    c.transform(0, 1, 1, 0, 0, 0);
    runner(width / 2 - 1000, width / 2 + 1000, depth);
    c.restore();
  }
  runner(bridge.y[0], bridge.y[1], width);
  inlay(c, art, v, level);
  if (level === 1) bridgeTrim(c, v);
  if (!level) {
    c.save();
    c.translate(width / 2, depth / 2);
    compass(c, art);
    c.restore();
  }
  c.fillStyle = "#13132940";
  c.fillRect(0, 0, width, depth);
  glow(c, width / 2, depth / 2, 10800, 10800, "#ffedbe4a");
  for (const f of v.furniture) {
    if (f.z === level * storey && f.lit)
      glow(c, f.x, f.y, 4100, 4100, "#ffbe56b0");
  }
  if (ink && camera) {
    drawNets(c, v, level, ink);
    c.setTransform(camera);
    seals(c, v, ink, level);
  }
  c.restore();

  c.save();
  plane(c, level * storey);
  c.beginPath();
  rect(c, vent);
  c.fillStyle = "#111923";
  c.fill();
  c.strokeStyle = brass;
  c.lineWidth = 95;
  c.stroke();
  for (let y = vent.y[0] + 200; y < vent.y[1]; y += 200) {
    line(c, "#76908c", level === 2 ? 140 : 42, vent.x[0], y, vent.x[1], y);
  }
  if (level === 1)
    for (let x = vent.x[0] + 200; x < vent.x[1]; x += 200)
      line(c, "#76908c", 45, x, vent.y[0], x, vent.y[1]);
  c.restore();
}
