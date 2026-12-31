import { line, path, type Brush } from "./art";
import type { combatFrame } from "./effects";
import { combatText, place, slows, type Box } from "./labels";
import { bodyHeight, clamp, project, type Actor } from "./model";
import type { Camera } from "./paint";

const lettering = "bold 13px system-ui, sans-serif";
const figures = "bold 19px Georgia, serif";

function plate(
  c: Brush,
  b: Box,
  own: boolean,
  name: string,
  status: string,
  number: string,
  extra: number,
  phase: number,
) {
  const { w, h } = b;
  const tint = own ? "#89ebd7" : "#ffab80";
  c.save();
  c.translate(Math.round(b.x), Math.round(b.y));
  path(c, 5, 0, w - 5, 0, w, 5, w, h - 5, w - 5, h, 5, h, 0, h - 5, 0, 5);
  c.closePath();
  c.strokeStyle = "#0c1720";
  c.lineWidth = 4;
  c.stroke();
  c.fillStyle = own ? "#122f34" : "#42232b";
  c.fill();
  c.strokeStyle = tint;
  c.lineWidth = 1;
  c.stroke();
  const mid = (w - extra) / 2;
  const icon = mid - c.measureText(name).width / 2 - 3;
  if (own) {
    c.beginPath();
    c.arc(icon, 12, 4, 0, Math.PI * 2);
    c.lineWidth = 2.5;
    c.stroke();
  } else {
    path(c, icon, 6, icon + 6, 12, icon, 18, icon - 6, 12);
    c.fillStyle = tint;
    c.fill();
    line(c, "#471e22", 2, icon - 3, 12, icon + 3, 12);
  }
  c.fillStyle = "#fff0cd";
  c.fillText(name, mid + 8, 12);
  if (number) {
    line(c, "#d9ad71aa", 1, w - extra, 4, w - extra, 20);
    c.font = figures;
    c.fillStyle = "#ffda85";
    c.fillText(
      number,
      w - extra / 2,
      12 + 3 * (1 - Math.min(1, phase * 4)) ** 2,
    );
    c.font = lettering;
  }
  if (status) {
    line(c, "#e8c48d66", 1, 6, 24, w - 6, 24);
    c.fillStyle = "#9affea";
    c.fillText(status, w / 2, 35);
  }
  c.restore();
}

export function drawLabels(
  c: Brush,
  actors: Actor[],
  camera: Camera,
  sizes: ReadonlyMap<string, number>,
  damage: ReturnType<typeof combatFrame>["damage"],
  tick: number,
) {
  if (!actors.length) return;
  const { clientWidth: width, clientHeight: height } = c.canvas;
  const { scale, player, ink } = camera;
  const eye = project(camera.focus);
  const text = combatText();
  const left = slows(actors, ink?.weave?.fields ?? [], tick);
  const occupied = [...(camera.hud ?? [])];
  const units = actors.map((a) => {
    const size = scale * (sizes.get(a.id) ?? 1);
    const p = project(a);
    const x = width / 2 + (p.x - eye.x) * scale;
    const h = bodyHeight(a.role) * size;
    const y = height / 2 + (p.y - eye.y) * scale - h;
    return { a, x, y, body: { x: x - 34 * size, y, w: 68 * size, h } };
  });
  const bodies = units.map((u) => u.body);
  c.save();
  c.setTransform(c.canvas.width / width, 0, 0, c.canvas.height / height, 0, 0);
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = figures;
  const reserve = Math.ceil(c.measureText("−99").width) + 14;
  c.font = lettering;
  const plates: (() => void)[] = [];
  for (const { a, x, y, body } of units) {
    const hit = damage.get(a.id);
    if (a.hp <= 0 && !hit) continue;
    const own = a.owner === player;
    const name = own ? text.own : a.owner === "pve" ? text.pve : text.rival;
    const ticks = left.get(a.id);
    const status = ticks ? text.slow(ticks) : "";
    const number = hit ? `−${hit.amount}` : "";
    c.font = figures;
    const extra = number ? Math.ceil(c.measureText(number).width) + 14 : 0;
    c.font = lettering;
    const base = Math.ceil(c.measureText(name).width) + 32;
    const w = Math.max(
      base + extra,
      Math.ceil(c.measureText(status).width) + 18,
    );
    // Leave room for the next two-digit hit without shuffling adjacent tags.
    const slot = Math.max(w, base + reserve);
    const h = status ? 46 : 24;
    const b =
      place(body, slot, h, width, height, occupied, bodies) ??
      place(body, w, h, width, height, occupied, bodies);
    if (!b) continue;
    occupied.push(b);
    const tag = { ...b, x: b.x + (b.w - w) / 2, w };
    const side = x < tag.x ? 1 : x > tag.x + w ? -1 : 0;
    const tipX = x + side * body.w * 0.28;
    const tipY = clamp(y + (side ? body.h * 0.08 : -3), 0, height);
    const startX = clamp(x, tag.x + 6, tag.x + w - 6);
    const startY = clamp(tipY, tag.y, tag.y + h);
    const tint = own ? "#89ebd7" : "#ffab80";
    line(c, "#101623", 4, startX, startY, tipX, tipY);
    line(c, tint, 2, startX, startY, tipX, tipY);
    if (side) {
      path(c, tipX, tipY - 4, tipX + 4, tipY, tipX, tipY + 4, tipX - 4, tipY);
      c.closePath();
      c.strokeStyle = "#101623";
      c.stroke();
      c.fillStyle = tint;
      c.fill();
    }
    plates.push(() =>
      plate(c, tag, own, name, status, number, extra, hit?.phase ?? 0),
    );
  }
  for (const draw of plates) draw();
  c.restore();
}
