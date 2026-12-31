import { isEnglish, seasonLanguage } from "../language.ts";
import { clamp, type Actor } from "./model.ts";
import { bindings, type Net } from "./net/field.ts";

export function combatText(language = seasonLanguage) {
  const en = isEnglish(language);
  return {
    own: en ? "Ally" : "我方",
    rival: en ? "Rival" : "对方",
    pve: "PvE",
    slow: (n: number) =>
      en ? `Slow · ${n} tick${n === 1 ? "" : "s"}` : `缓速 ${n}拍`,
  };
}

// The longer surviving field wins. Never infer membership from the
// interpolated feet or carry a binding into the next snapshot.
export function slows(actors: Actor[], fields: Net[], tick: number) {
  const left = new Map<string, number>();
  for (const net of fields) {
    if (tick < net.startTick || tick >= net.untilTick) continue;
    for (const a of bindings(net, actors))
      left.set(a.id, Math.max(left.get(a.id) ?? 0, net.untilTick - tick));
  }
  return left;
}

export type Box = { x: number; y: number; w: number; h: number };

function overlaps(a: Box, b: Box) {
  return (
    a.x < b.x + b.w + 5 &&
    b.x < a.x + a.w + 5 &&
    a.y < b.y + b.h + 5 &&
    b.y < a.y + a.h + 5
  );
}

// All boxes are in CSS pixels, independent of zoom and devicePixelRatio.
// Try the crown, then both shoulders. A cramped row can step aside or up,
// but never displace a sprite, cover another label or pin an offscreen hit.
export function place(
  body: Box,
  w: number,
  h: number,
  width: number,
  height: number,
  occupied: Box[],
  bodies: Box[],
) {
  const x = body.x + body.w / 2;
  if (x < 0 || x > width || body.y + body.h < 0 || body.y > height) return;
  const mid = clamp(x - w / 2, 9, width - w - 9);
  const top = clamp(body.y - h - 10, 9, height - h - 9);
  let best: Box | undefined;
  let cost = Infinity;
  for (const dx of [0, 1, -1, 2, -2]) {
    const left =
      dx === 0
        ? mid
        : x +
          Math.sign(dx) *
            ((body.w + w) / 2 + 8 + (Math.abs(dx) - 1) * (w + 6)) -
          w / 2;
    if (left < 8 || left + w > width - 8) continue;
    for (const row of [0, 1, -1, 2, -2, 3, -3]) {
      const b = { x: left, y: top + row * (h + 6), w, h };
      if (
        b.y < 8 ||
        b.y + h > height - 8 ||
        occupied.some((r) => overlaps(b, r))
      )
        continue;
      // Two heads can line up exactly. Even when a higher row is empty,
      // don't run its leader down through the rear unit or its plaque.
      const stem = { x: x - 2, y: b.y + h, w: 4, h: body.y - b.y - h };
      const blocked =
        dx === 0 &&
        stem.h > 0 &&
        (occupied.some((r) => overlaps(stem, r)) ||
          bodies.some((r) => r !== body && overlaps(stem, r)));
      const score =
        Math.hypot(left - mid, b.y - top) +
        (blocked ? 240 : 0) +
        bodies.filter((r) => overlaps(b, r)).length * 180;
      if (score < cost) {
        cost = score;
        best = b;
        if (!cost) return best;
      }
    }
  }
  return best;
}
