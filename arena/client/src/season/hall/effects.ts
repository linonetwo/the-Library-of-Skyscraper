import { glow, line, path, type Brush } from "./art";
import { duration, type Impact } from "./combat";
import { project, type Actor } from "./model";

export type Reaction = { lean: number; facing?: number };

function shot(c: Brush, length: number, t: number) {
  if (t > 1) return;
  glow(c, 0, 0, 27, 18, "#ffedaf");
  const end = length * Math.min(1, t * 1.65);
  const start = Math.max(0, length * (t - 0.34) * 1.65);
  line(c, "#e47526a8", 9, start, 0, end, 0);
  line(c, "#fff0ba", 2.8, start, 0, end, 0);
  glow(c, end, 0, 20, 8, "#fff8bd");
}

function melee(c: Brush, length: number, t: number) {
  if (t > 1) return;
  c.translate(length, 0);
  c.rotate((t - 0.5) * 1.25);
  c.globalAlpha = 1 - t * t;
  c.beginPath();
  c.moveTo(-61, -56);
  c.quadraticCurveTo(37, -28, 15, 57);
  c.quadraticCurveTo(16, -15, -61, -56);
  c.fillStyle = "#ffe6a7";
  c.fill();
  c.beginPath();
  c.moveTo(-45, -60);
  c.quadraticCurveTo(35, -30, 21, 41);
  c.strokeStyle = "#ffaf55";
  c.lineWidth = 2;
  c.stroke();
}

function burst(c: Brush, t: number) {
  if (t < 0 || t >= 1) return;
  c.save();
  c.globalAlpha = 1 - t;
  glow(c, 0, 0, 67, 60, "#ef4825eb");
  glow(c, 0, 0, 37, 32, "#fff6cb");
  for (let i = 0; i < 11; i++) {
    c.rotate((2 * Math.PI) / 11);
    const inner = 6 + 36 * t;
    const outer = inner + (1 - t) * (i % 3 === 0 ? 42 : 18);
    path(c, inner, -3, outer, 0, inner, 3);
    c.fillStyle = i % 2 ? "#fff7d3" : "#ffb955";
    c.fill();
  }
  c.restore();
}

// The painted positions, never a prior room or off-floor actor, determine
// both ends of a cue. The server alone decides that a hit took place.
export function combatFrame(
  actors: Actor[],
  hits: Impact[],
  now: number,
  storey: number,
  sizes: ReadonlyMap<string, number>,
  reduced: boolean,
) {
  const visible = new Map(actors.map((a) => [a.id, a]));
  const reactions = new Map<string, Reaction>();
  const cues: { target: Actor; draw: (c: Brush) => void }[] = [];
  const damage = new Map<string, { amount: number; phase: number }>();
  for (const hit of hits) {
    const target = visible.get(hit.target);
    const age = now - hit.start;
    if (!target || age < 0 || age >= duration) continue;
    if (reduced) {
      damage.set(target.id, { amount: hit.damage, phase: 0.5 });
      continue;
    }
    const origin = project(target);
    const body = sizes.get(target.id) ?? 1;
    const chest = body * 84;
    const strikes = hit.strikes.flatMap((s) => {
      const source = visible.get(s.source);
      if (
        !source ||
        Math.floor(source.z / storey) !== Math.floor(target.z / storey)
      )
        return [];
      const foot = project(source);
      const size = sizes.get(source.id) ?? 1;
      const facing = Math.sign(origin.x - foot.x);
      // Tip of the scout's registered ready cel, or the forward hand.
      const a = {
        x: foot.x + facing * (source.role === "scout" ? 31 : 25) * size,
        y: foot.y - (source.role === "scout" ? 95 : 65) * size,
      };
      const dx = origin.x - a.x,
        dy = origin.y - chest - a.y;
      const length = Math.hypot(dx, dy);
      if (length < 1) return [];
      if (age < 290 && !reactions.has(source.id))
        reactions.set(source.id, {
          lean: Math.sin((Math.PI * age) / 290) * (s.kind === "shot" ? 4 : 11),
          facing: facing || undefined,
        });
      return [{ ...s, a, dx, dy, length }];
    });
    const delay = strikes.length ? 135 : 0;
    const t = (age - delay) / (duration - delay);
    if (t >= 0) damage.set(target.id, { amount: hit.damage, phase: t });
    if (t >= 0 && t < 0.42)
      reactions.set(target.id, { lean: -12 * Math.sin((Math.PI * t) / 0.42) });
    cues.push({
      target,
      draw(c) {
        for (const s of strikes) {
          c.save();
          c.translate(s.a.x, s.a.y);
          c.rotate(Math.atan2(s.dy, s.dx));
          if (s.kind === "shot") shot(c, s.length, age / 222);
          else melee(c, s.length, age / 315);
          c.restore();
        }
        if (t < 0) return;
        c.save();
        c.translate(origin.x, origin.y - chest);
        burst(c, t * 2.3);
        c.restore();
      },
    });
  }
  return { reactions, cues, damage };
}
