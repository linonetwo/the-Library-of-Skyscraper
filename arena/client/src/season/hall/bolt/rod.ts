import { line, type Art, type Brush } from "../art";
import type { Ink } from "../ink/marks";
import { palm } from "../ink/staff";
import { project } from "../model";
import type { Pose } from "../motion";
import { samePoint } from "./cues";

// The nib is purely an art anchor. It never supplies a trajectory or target.
export function nock(ink: Ink, art: Art, a: Pose) {
  if (!ink.staff || !a.hp || a.role !== "guard") return;
  const cue = ink.bolts?.find((b) => b.source === a.id && b.seq <= 1);
  if (!cue || !samePoint(a, cue.origin)) return;
  const charging = cue.phase === "started",
    release = cue.phase === "released";
  const age =
    (ink.time - cue.tick) /
    (charging ? cue.releaseTick - cue.tick : release ? 1 : 0.55);
  if (age < 0 || age >= 1) return;
  const t = ink.reduced ? 0.5 : age;
  const frame = charging
    ? Math.floor(3 * t)
    : release
      ? 3 + Math.floor(5 * t)
      : 2 - Math.floor(3 * t);
  const facing = a.facing || -1;
  const lean = ink.reduced
    ? 0
    : release
      ? 7 * (1 - t)
      : -5 * (charging ? t : 1 - t);
  const staff = ink.staff(
    palm(art, project(a), facing, lean),
    frame,
    facing,
    -0.6,
  );
  return {
    reaction: { facing, lean },
    underneath: staff.underneath,
    above(c: Brush) {
      staff.above(c);
      c.save();
      c.translate(staff.tip.x, staff.tip.y);
      c.rotate(facing * 0.63);
      if (!charging) c.globalAlpha *= 1 - t;
      const length = charging ? 12 + 19 * t : 31;
      for (const side of [-1, 1]) {
        c.save();
        c.scale(side, 1);
        if (!charging && !release) {
          c.translate(t * 23, t * t * 32);
          c.rotate(t * 1.7);
        }
        const wing = 5 + (charging ? (1 - t) * 7 : t * 7);
        const plume = [0, 4, wing, -length * 0.43, 0, -length, 2, -4];
        line(c, "#281b35", 4.5, ...plume);
        line(c, "#ffe696", 2.1, ...plume);
        for (const f of [0.3, 0.48, 0.66])
          line(
            c,
            "#fffcec",
            1.4,
            2,
            -length * f,
            wing + 2,
            -length * (f + 0.17),
          );
        c.restore();
      }
      c.restore();
    },
  };
}
