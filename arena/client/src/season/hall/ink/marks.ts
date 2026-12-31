import { plane, rect, type Art, type Brush } from "../art";
import { project, rise, type HallView } from "../model";
import type { Pose } from "../motion";
import { pose, type Cast } from "./cues";
import { pigment } from "./pigment";
import { palm, type Staff } from "./staff";
import type { Fold } from "../blink/cues";
import type { Weave } from "../net/cues";
import type { BoltCue } from "../bolt/cues";

export type Ink = {
  casts: Cast[];
  folds?: Fold[];
  weave?: Weave;
  bolts?: BoltCue[];
  time: number;
  reduced: boolean;
  staff?: Staff;
};

// Flat marks are called inside the actual floor's even-odd clip. A hit
// midway up a flight belongs to its ramp instead, not to the lower floor.
export function seals(
  c: Brush,
  v: HallView,
  ink: Ink,
  level: number,
  slope = false,
) {
  for (const { cue, landing: p } of ink.casts) {
    if (
      !p ||
      Math.floor(p.z / v.storey) !== level ||
      !!(p.z % v.storey) !== slope
    )
      continue;
    const sampled = pose(cue, ink.time, ink.reduced);
    if (!sampled || (sampled.phase !== 2 && sampled.phase !== 4)) continue;
    const foot = project(p);
    c.save();
    if (slope) {
      const stair = v.stairs[level];
      if (!stair) {
        c.restore();
        continue;
      }
      const gradient = (rise * v.storey) / (stair.y[1] - stair.y[0]);
      c.translate(foot.x, foot.y);
      c.transform(1, gradient / 0.128, 0, 1 - gradient / 0.064, 0, 0);
      const ramp = c.getTransform();
      c.translate(-foot.x, -foot.y);
      plane(c, p.z);
      c.beginPath();
      rect(c, stair);
      c.clip();
      c.setTransform(ramp);
    } else c.translate(foot.x, foot.y);
    const age =
      sampled.phase === 4 ? 0.55 + 0.45 * (sampled.age - 1) : sampled.age;
    pigment(c, 3, ink.reduced ? 0.35 : age, 124, 62);
    c.restore();
  }
}

export function held(
  ink: Ink,
  art: Art,
  a: Pose,
  view: HallView,
  size: number,
) {
  if (!ink.staff || a.role !== "guard") return;
  const cast = ink.casts.find((s) => s.caster === a.id);
  if (!cast) return;
  const { cue, landing } = cast;
  const sample = pose(cue, ink.time, ink.reduced);
  if (!sample) return;
  const { frame, phase, age } = sample;
  const foot = project(a);
  const onDeck = (p: { z: number }) =>
    Math.floor(p.z / view.storey) === Math.floor(a.z / view.storey);
  const aim =
    landing ?? (phase === 0 && view.actors.find((t) => t.id === cue.target));
  const goal = aim && onDeck(aim) ? project(aim) : undefined;
  const dx = goal ? goal.x - foot.x : (a.facing ?? -1),
    dy = goal ? goal.y - foot.y : 0;
  const facing = Math.sign(dx) || a.facing || -1;
  const lean = ink.reduced ? 0 : [0, -3, -5, 10, 8, 4, 2, 0][frame];
  const staff = ink.staff(palm(art, foot, facing, lean), frame, dx, dy);
  return {
    reaction: { lean, facing },
    underneath: staff.underneath,
    above(c: Brush) {
      staff.above(c);
      const tip = staff.tip;
      c.save();
      c.translate(tip.x, tip.y);
      if (phase === 0 || phase === 1)
        pigment(c, phase, age, phase === 0 ? 36 : 48);
      if (phase === 2 && landing && goal && age < 0.42 && !ink.reduced) {
        const x = foot.x + dx / size - tip.x,
          y = foot.y + dy / size - tip.y;
        c.translate(x / 2, y / 2);
        c.rotate(Math.atan2(y, x));
        const length = Math.hypot(x, y);
        pigment(c, 2, age, length / 2, Math.min(34, length * 0.18));
      }
      c.restore();
    },
  };
}
