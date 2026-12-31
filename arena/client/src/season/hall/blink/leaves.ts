import { glow, path, type Art, type Brush } from "../art";
import { project, rise } from "../model";
import { palm } from "../ink/staff";
import type { Ink } from "../ink/marks";
import type { Pose } from "../motion";
import { tile } from "../tiles";
import type { Fold } from "./cues";
import { foldPose, presented } from "./pose";

const height = rise * 1850;

function pages(c: Brush, phase: number, age: number) {
  glow(c, 0, 0, 105, 122, phase === 1 ? "#ff80463f" : "#68ffee44");
  if (tile(c, "blink", phase, age, 94, 96)) return;
  // Distinct static open-book contour when no graphics backend is available.
  c.lineWidth = 2.4;
  c.strokeStyle = phase === 1 ? "#ff9359" : "#ffe39d";
  c.fillStyle = "#513125b0";
  for (const side of [-1, 1]) {
    const x = side * (phase === 1 ? 42 : 65);
    path(c, 0, -48, x, -67, x, 42, 0, 61);
    c.closePath();
    c.fill();
    c.stroke();
  }
}

// The origin is a fading impression of the same cel, not another actor:
// no duplicate badge, foot ring, shadow, selection or combat target.
export function departure(
  c: Brush,
  art: Art,
  ink: Ink,
  fold: Fold,
  size: number,
) {
  const sample = foldPose(fold, ink.time, ink.reduced);
  if (!sample || !fold.landing) return;
  const p = project(fold.origin);
  c.save();
  c.translate(p.x, p.y - (height * size) / 2);
  c.scale(size, size);
  pages(c, 2, sample.age);
  if (sample.source) {
    const sign = Math.sign(project(fold.landing).x - p.x) || -1;
    const w = (height * art.guard.width) / art.guard.height;
    c.scale(sign * sample.source, 1);
    c.globalAlpha *= 0.84 * sample.source;
    c.drawImage(art.guard, -w / 2, -height / 2, w, height);
  }
  c.restore();
}

export function turning(ink: Ink, art: Art, a: Pose) {
  const fold = ink.folds?.find((f) => f.caster === a.id);
  if (!fold) return;
  const sample = foldPose(fold, ink.time, ink.reduced);
  if (!sample) return;
  const { age, phase, frame, lean, body } = sample;
  const foot = project(a);
  const goal = fold.landing ?? fold.cue.destination;
  const from = project(fold.origin);
  const to = goal ? project(goal) : from;
  const dx = to.x - from.x;
  const facing = Math.sign(dx) || a.facing || -1;
  const staff = ink.staff?.(
    palm(art, foot, facing, lean),
    frame,
    dx || facing,
    to.y - from.y,
  );
  return {
    reaction: { lean, facing },
    underneath(c: Brush) {
      c.save();
      c.translate(foot.x, foot.y - height / 2);
      pages(c, phase, age);
      c.restore();
      c.save();
      if (body < 1) {
        c.transform(Math.max(0.001, body), 0, 0, 1, foot.x * (1 - body), 0);
        c.globalAlpha *= Math.min(1, body * 2);
      }
      staff?.underneath(c);
    },
    above(c: Brush) {
      staff?.above(c);
      c.restore();
      presented(fold, sample);
    },
  };
}
