import { clamp, pan, project, type Actor, type HallView, type Point } from "../model.ts";
import type { BoltCue } from "./cues.ts";

// Keep the bridge cut at the caster's floor. Only a cast from the selected
// actor can widen the shot; an opponent entering the hall cannot move it.
export function flightFrame(
  view: HallView, bolts: BoltCue[], actor: Actor, eye: Point,
  zoom: number, size: { w: number; h: number }, time: number, reduced: boolean,
) {
  const cue = bolts.filter(b => b.source === actor.id).at(-1);
  if (!cue || cue.phase === "interrupted" || cue.phase === "rejected") return;
  const lower = view.actors.find(a => a.owner === "pve" && a.z < actor.z && a.hp > 0);
  const aim = lower ?? cue.segment?.to;
  if (!aim || actor.z - aim.z < view.storey / 2) return;
  const a = project(actor), b = project(aim);
  const left = Math.min(a.x,b.x)-64, right = Math.max(a.x,b.x)+64;
  const top = Math.min(a.y,b.y)-213, bottom = Math.max(a.y,b.y)+38;
  const scale = Math.min(zoom, (size.w-40)/(right-left), (size.h-152)/(bottom-top));
  const origin = project(eye);
  const dx = (left+right)/2-origin.x;
  const dy = (top+bottom)/2-origin.y;
  const done = cue.phase === "hit" || cue.phase === "miss";
  const remaining = done ? cue.tick + 2 - time : 1;
  const fade = clamp(Math.min(time - cue.startedTick, remaining) * 2.5, 0, 1);
  const t = reduced ? 1 : fade*fade*(3-2*fade);
  const window = actor.surface === "bridge" ? {
    x: view.well.x[0], y: view.bridge.y[1] + 1200, z: actor.z,
  } : undefined;
  return { focus: pan(view, eye, dx*t, dy*t), zoom: zoom+(scale-zoom)*t, window };
}
