import { line, type Art, type Brush } from "../art";
import { palm } from "../ink/staff";
import type { Ink } from "../ink/marks";
import { project } from "../model";
import type { Pose } from "../motion";

// Share only the registered grip and eight staff poses. Tighten four
// short threads at the nib; never draw a ray to an intended anchor.
export function castingNet(ink: Ink, art: Art, a: Pose) {
  if (!ink.staff || a.role !== "guard") return;
  const cue = ink.weave?.casts.find((c) => c.source === a.id);
  if (!cue) return;
  const charge = cue.phase === "started",
    release = cue.phase === "released";
  const target = release ? cue.impact : cue.destination;
  const age = (ink.time - cue.tick) / (charge ? 2 : release ? 1 : 0.5);
  if (!target || age < 0 || age >= 1) return;
  const t = ink.reduced ? 0.5 : age;
  const frame = charge
    ? Math.floor(t * 3)
    : release
      ? 3 + Math.floor(t * 5)
      : 2 - Math.floor(t * 3);
  const foot = project(a),
    goal = project(target);
  const dx = goal.x - foot.x,
    dy = goal.y - foot.y;
  const facing = Math.sign(dx) || a.facing || -1;
  const lean = ink.reduced
    ? 0
    : release
      ? 6 * (1 - t)
      : -4 * (charge ? t : 1 - t);
  const staff = ink.staff(
    palm(art, foot, facing, lean),
    frame,
    dx || facing,
    dy,
  );
  return {
    reaction: { lean, facing },
    underneath: staff.underneath,
    above(c: Brush) {
      staff.above(c);
      if (release) return;
      c.save();
      c.translate(staff.tip.x, staff.tip.y);
      if (!charge) c.globalAlpha *= 1 - t;
      const d = charge ? 7 + 12 * (1 - t) : 7 + 19 * t;
      for (let i = 0; i < 4; i++) {
        c.rotate(Math.PI / 2);
        line(c, "#16404b", 3.5, 0, -d, d, 0);
        line(c, "#9cfeed", 1.6, 0, -d, d, 0);
        c.fillStyle = "#ffe196";
        c.fillRect(d - 2, -2, 4, 4);
      }
      c.restore();
    },
  };
}
