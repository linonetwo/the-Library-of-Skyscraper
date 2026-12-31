import { glow, line, path, type Brush } from "../art";
import type { Cover } from "../cover";
import { project, rise } from "../model";
import { readingMs, type Reading } from "./shelf";

// Paint inside the existing cabinet's sort slot, not over the HUD or a
// nearer character. One short turn even when several readers finish together.
export function turnPage(c: Brush, rack: Cover, reading: Reading, now: number) {
  const t = (now - reading.start) / readingMs;
  if (t < 0 || t >= 1) return;
  const { action, supplies } = reading.receipt;
  const p = project(rack);
  const phase = Math.sin(Math.PI * t);
  const tint =
    supplies > 0
      ? "#98efd1"
      : action === "identifyShelf"
        ? "#ffc062"
        : "#ffebbb";
  c.save();
  c.translate(p.x - rack.size[1] * 0.015, p.y - rack.size[2] * rise * 0.5);
  c.globalAlpha *= Math.min(1, 3.8 * phase);
  glow(c, 0, 0, 78, 74, tint + "a3");
  c.translate(0, 20 - 48 * (1 - (1 - t) ** 3));
  c.rotate(-0.1);
  for (const direction of [-1, 1, Math.cos(t * Math.PI)]) {
    const fold = Math.abs(direction) < 1 ? phase : 0;
    c.save();
    c.transform(direction, -0.1 - 0.38 * fold, 0, 1, 0, 0);
    path(c, 0, 12, 0, -18, 9, -22, 26, -22, 26, 8, 10, 8, 0, 12);
    c.fillStyle = fold ? "#fff2c6" : "#e4bc7e";
    c.fill();
    c.strokeStyle = "#573525";
    c.lineWidth = 1.8;
    c.stroke();
    for (const y of [-12, -7, -2])
      line(c, "#896346", 1.2, 5, y + 2, 10, y, y === -2 ? 15 : 21, y);
    c.restore();
  }
  if (supplies > 0) {
    c.fillStyle = tint;
    c.font = "bold 15px sans-serif";
    c.textAlign = "center";
    c.lineWidth = 4;
    c.strokeStyle = "#19272b";
    const result = `补给 +${supplies}`;
    c.strokeText(result, 0, -36);
    c.fillText(result, 0, -36);
  }
  c.restore();
}
