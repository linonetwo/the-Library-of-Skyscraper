import { isReplayReset } from "./eventReplay.ts";
import type { Snapshot } from "./types";
import type { ReplayTimeline } from "./useReplay";
export function replayClaims(timeline: ReplayTimeline | null) {
    const result: {index:number; operationIndex:number; event: Snapshot["events"][number]}[] = [];
    const seen = new Set<string>();
    const resets = ((timeline?.ruleHistory?.changes ?? []).filter(change => "reset" in change).map(change => change.operationIndex));
    for (const [index, frame] of (timeline?.frames ?? []).entries()) {
      if (isReplayReset(frame, timeline?.frames[index - 1], resets)) seen.clear();
      for (const event of frame.snapshot.events) {
        if (event.tactical?.action !== "claim") continue;
        const key = JSON.stringify(event);
        if (seen.has(key)) continue;
        seen.add(key); result.push({index, operationIndex:frame.operationIndex, event});
      }
    }
    return result;
}
