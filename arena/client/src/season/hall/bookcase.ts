import { glow, line, path, plane, type Art, type Brush } from "./art";
import { bounds, opacity, type Cover } from "./cover";
import { project, rise, type Point } from "./model";

// Render both fronts and the crown together. Compositing a single faded
// silhouette keeps mullions from becoming opaque again where layers overlap.
const cached = new WeakMap<Cover, HTMLCanvasElement>();
function elevation(
  c: Brush,
  art: Art,
  length: number,
  h: number,
  oak: boolean,
) {
  const wood = c.createLinearGradient(0, 0, length, 0);
  wood.addColorStop(0, "#352029");
  wood.addColorStop(0.45, oak ? "#945536" : "#633731");
  wood.addColorStop(1, "#301d25");
  c.fillStyle = wood;
  c.fillRect(0, 0, length, h);
  const bays = Math.max(1, Math.round(length / 60));
  const step = length / bays;
  for (let i = 0; i < bays; i++) {
    const left = i * step;
    c.save();
    c.translate(left + 5, 13);
    // Rectify a book-filled face from #309's isometric shelf, then
    // project the flat panel onto the actual long/short sides of this box.
    c.scale((step - 10) / 39, (h - 38) / 107);
    c.beginPath();
    c.rect(0, 0, 39, 107);
    c.clip();
    c.transform(1, -0.47, 0, 1, 0, 0);
    c.drawImage(art.atlas, 946, 56, 39, 126, 0, 0, 39, 126);
    c.restore();
    if (oak) {
      c.fillStyle = "#1d141956";
      c.fillRect(left + 5, 13, step - 10, h - 38);
    }
    c.strokeStyle = "#b58048";
    c.lineWidth = 1;
    c.strokeRect(left + 5, 13, step - 10, h - 38);
    for (const t of [0.32, 0.65]) {
      const y = 13 + (h - 38) * t;
      line(c, "#482b2a", 6, left + 4, y, left + step - 4, y);
      line(c, "#bb8150", 1, left + 4, y - 2, left + step - 4, y - 2);
    }
    c.strokeRect(left + 6, h - 22, step - 12, 12);
    c.fillStyle = "#eac581";
    c.fillRect(left + step / 2 - 4, h - 18, 8, 2);
  }
  for (let i = 0; i <= bays; i++) {
    const x = i * step;
    line(c, "#3c2427", 6, x, 4, x, h - 5);
    line(c, "#bf8750", 1.6, x - 1, 4, x - 1, h - 5);
    for (const y of [9, h - 9]) {
      c.fillStyle = "#a9733c";
      c.fillRect(x - 4, y - 4, 8, 8);
      c.fillStyle = "#ffdb90";
      c.fillRect(x - 2, y - 2, 3, 2);
    }
  }
  for (const y of [3, 9, h - 5]) line(c, "#ce924d", 2, 0, y, length, y);
}

function pipes(c: Brush, w: number, h: number) {
  c.fillStyle = "#203038";
  c.fillRect(0, 0, w, h);
  for (const y of [4, h - 15]) {
    line(c, "#875334", 13, 0, y + 5, w, y + 5);
    line(c, "#f3c37c", 2, 0, y, w, y);
  }
  for (let x = 12; x < w - 6; x += 23) {
    const tube = c.createLinearGradient(x - 8, 0, x + 8, 0);
    tube.addColorStop(0, "#3b2427");
    tube.addColorStop(0.35, "#d48645");
    tube.addColorStop(0.5, "#ffe1a0");
    tube.addColorStop(1, "#67382a");
    c.fillStyle = tube;
    c.fillRect(x - 8, 14, 16, h - 28);
    for (const y of [19, h * 0.64, h - 23]) {
      line(c, "#271b20", 9, x - 10, y, x + 10, y);
      line(c, "#c7955b", 5, x - 10, y - 1, x + 10, y - 1);
    }
  }
  c.save();
  c.translate(w / 2, h * 0.42);
  for (let i = 0; i < 6; i++) {
    c.rotate(Math.PI / 3);
    line(c, "#a13629", 4, 0, 0, 21, 0);
  }
  for (const [r, color, weight] of [
    [21, "#512825", 9],
    [21, "#cf5234", 5],
    [6, "#edbb63", 6],
  ] as const) {
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.strokeStyle = color;
    c.lineWidth = weight;
    c.stroke();
  }
  c.restore();
}

function cabinet(f: Cover, art: Art) {
  const ready = cached.get(f);
  if (ready) return ready;
  const [x, y, z] = f.size;
  const w = (x + y) * 0.032,
    d = w / 2,
    h = z * rise;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil((w + 8) * 4);
  canvas.height = Math.ceil((h + d * 2 + 16) * 2);
  const c = canvas.getContext("2d")!;
  c.scale(2, 2);
  c.translate(w + 8, h + d + 8);
  // Use the world axes, not the room half: +Y runs down-left. The
  // anti-diagonal top edge keeps its exact projected aspect ratio.
  for (const sign of [-1, 1]) {
    const dx = sign < 0 ? x / 2 : -x / 2,
      dy = sign < 0 ? -y / 2 : y / 2;
    const p = project({ x: dx, y: dy, z });
    c.save();
    c.transform(sign, 0.5, 0, 1, p.x, p.y);
    const length = (sign < 0 ? y : x) * 0.064;
    if (f.kind === "SteamWall") pipes(c, length, h);
    else elevation(c, art, length, h, sign > 0);
    c.restore();
  }
  plane(c, z);
  c.fillStyle = art.stone(f.kind === "SteamWall" ? "slate" : "timber");
  c.fillRect(-x / 2, -y / 2, x, y);
  for (const [inset, color, width] of [
    [8, "#341e26", 63],
    [34, "#efc682", 20],
    [126, "#c18c4f", 18],
  ] as const) {
    c.lineWidth = width;
    c.strokeStyle = color;
    c.strokeRect(-x / 2 + inset, -y / 2 + inset, x - inset * 2, y - inset * 2);
  }
  // Matching brass corner protectors are visible even at full-room zoom.
  for (const i of [-1, 1])
    for (const j of [-1, 1]) {
      const a = i * (x / 2 - 45),
        b = j * (y / 2 - 45);
      path(c, a, b, a - i * 215, b, a, b - j * 215);
      c.fillStyle = "#dcaa61";
      c.fill();
    }
  cached.set(f, canvas);
  return canvas;
}

export function cover(c: Brush, art: Art, f: Cover, actors: Point[]) {
  const { x, y } = project(f);
  const { x0, y0 } = bounds(f);
  const [w, d, h] = f.size;
  c.save();
  plane(c, f.z);
  glow(c, f.x, f.y, w * 0.95, d * 0.83, "#170e1bef");
  c.fillStyle = "#231922";
  c.fillRect(x0, y0, w, d);
  c.lineWidth = 33;
  c.strokeStyle = "#e6b56f";
  c.strokeRect(x0 - 40, y0 - 40, w + 80, d + 80);
  c.restore();

  const sheet = cabinet(f, art);
  const half = (w + d) * 0.032;
  c.save();
  c.globalAlpha = opacity(f, actors);
  c.drawImage(
    sheet,
    x - half - 8,
    y - h * rise - half / 2 - 8,
    sheet.width / 2,
    sheet.height / 2,
  );
  c.restore();
}
