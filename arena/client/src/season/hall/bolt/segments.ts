import { clamp, type Point } from "../model.ts";
import type { BoltCue } from "./cues.ts";

export type Flight = {
  cue: BoltCue;
  phase: "flight" | "hit" | "break";
  head: Point;
  t: number;
  age: number;
  seed: number;
};

// Only visual variation, identical across refreshes and replay seeks.
function seed(c: BoltCue) {
  let n = 0;
  for (const char of `${c.id}:${c.fxRevision}`)
    n = Math.imul(31, n) + char.charCodeAt(0);
  return (n >>> 0) / 4294967296;
}

// renderTick is an absolute playback position. Never join two DTOs or
// extrapolate beyond a clipped endpoint, even if the target is still visible.
export function sampleBolt(
  cue: BoltCue,
  renderTick: number,
  reduced: boolean,
): Flight | undefined {
  if (!cue.segment) return;
  const { from, to, fromTick, toTick } = cue.segment;
  if (renderTick < fromTick) return;
  if (renderTick < toTick) {
    const age = clamp((renderTick - fromTick) / (toTick - fromTick), 0, 1);
    const t = reduced ? 0.65 : age;
    const mix = (a: number, b: number) => a + t * (b - a);
    const head = {
      x: mix(from.x, to.x),
      y: mix(from.y, to.y),
      z: mix(from.z, to.z),
    };
    return { cue, phase: "flight", head, t, age: t, seed: seed(cue) };
  }
  const age = (renderTick - toTick) / 0.62;
  if (age >= 1 || !cue.impact) return;
  const phase =
    cue.phase === "hit" ? "hit" : cue.reason === "cover" ? "break" : null;
  if (phase)
    return {
      cue,
      phase,
      head: to,
      t: 1,
      age: reduced ? 0.4 : age,
      seed: seed(cue),
    };
}
