import type { Snapshot } from "./types";
import type { ReplayTimeline } from "./useReplay";
export function replayClaims(timeline: ReplayTimeline | null) {
    const result: {index:number; operationIndex:number; event: Snapshot["events"][number]}[] = [];
    const seen = new Set<string>();
    let previousTick = -1;
    const resets = new Set((timeline?.ruleHistory?.changes ?? []).filter(change => "reset" in change).map(change => change.operationIndex));
    for (const [index, frame] of (timeline?.frames ?? []).entries()) {
      if (frame.tick < previousTick || resets.has(frame.operationIndex)) seen.clear();
      previousTick = frame.tick;
      for (const event of frame.snapshot.events) {
        if (event.tactical?.action !== "claim") continue;
        const key = JSON.stringify(event);
        if (seen.has(key)) continue;
        seen.add(key); result.push({index, operationIndex:frame.operationIndex, event});
      }
    }
    return result;
}
