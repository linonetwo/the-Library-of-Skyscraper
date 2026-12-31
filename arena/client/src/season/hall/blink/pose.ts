import type { Fold } from "./cues.ts";

const ease = (t: number) => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};

// The old silhouette fits inside the closing leaf. Only once it is gone
// can the new one open. The authoritative foot and hit tests never tween.
export function foldPose({ cue }: Fold, time: number, reduced: boolean) {
  const elapsed = time - cue.tick;
  if (elapsed < 0) return;
  if (cue.phase === "started") {
    if (time >= cue.releaseTick) return;
    const age = reduced ? 0.66 : elapsed / (cue.releaseTick - cue.tick);
    return {
      phase: 0,
      age,
      frame: Math.floor(age * 3),
      lean: reduced ? 0 : -6 * ease(age),
      body: 1,
      source: 0,
    };
  }
  if (elapsed >= 1) return;
  if (cue.phase !== "released") {
    if (elapsed >= 0.7) return;
    const age = reduced ? 0.42 : elapsed / 0.7;
    return {
      phase: 1,
      age,
      frame: 2 - Math.floor(age * 3),
      lean: reduced ? 0 : -9 * Math.sin(Math.PI * age),
      body: 1,
      source: 0,
    };
  }
  const age = reduced ? 0.56 : elapsed;
  const body = reduced ? 1 : ease((age - 0.25) / 0.36);
  return {
    phase: 3,
    age,
    frame: 3 + Math.floor(age * 5),
    lean: reduced ? 0 : 7 * Math.sin(Math.PI * age),
    body,
    source: reduced ? 0 : 1 - ease(age / 0.24),
  };
}
