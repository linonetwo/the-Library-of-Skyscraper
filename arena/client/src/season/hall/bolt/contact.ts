import { english } from "../../language.ts";
import type { Brush } from "../art.ts";
import { place, type Box } from "../labels.ts";
import { project } from "../model.ts";
import type { Flight } from "./segments.ts";

export function caption(f: Flight, en = english) {
  if (f.phase === "hit") return `PvE −${f.cue.damage}`;
  if (f.phase === "break") {
    if (f.cue.impactSurface === "bridge") return en ? "Bridge" : "桥板阻挡";
    return en ? "Blocked" : "被阻挡";
  }
}

// A receipt belongs to the last observed point, never to a moving unit.
export function contactMark(c: Brush, f: Flight, hud: readonly Box[] = []) {
  const { clientWidth: w, clientHeight: h } = c.canvas;
  const sx = c.canvas.width / w, sy = c.canvas.height / h;
  const p = c.getTransform().transformPoint(project(f.head));
  const x = p.x / sx, y = p.y / sy;
  const body = { x: x - 36, y: y - 55, w: 72, h: 110 };
  const box = place(body, 90, 28, w, h, [...hud], [body]);
  if (!box || y < 0 || y > h) return;
  const color = f.phase === "hit" ? "#ffdd88" : "#8fe9fa";
  c.save();
  c.setTransform(sx, 0, 0, sy, 0, 0);
  c.globalAlpha = Math.min(1, (1 - f.age) * 4);
  c.beginPath();
  c.moveTo(box.x + 45, box.y + 14);
  c.lineTo(x, y);
  c.moveTo(x + 9, y);
  c.arc(x, y, 9, 0, 2 * Math.PI);
  c.strokeStyle = "#172131";
  c.lineWidth = 5;
  c.stroke();
  c.strokeStyle = color;
  c.lineWidth = 2;
  c.stroke();
  c.beginPath();
  c.roundRect(box.x, box.y, 90, 28, 6);
  c.fillStyle = "#172131";
  c.fill();
  c.stroke();
  c.fillStyle = color;
  c.font = "bold 16px system-ui";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(caption(f)!, box.x + 45, box.y + 14);
  c.restore();
}
