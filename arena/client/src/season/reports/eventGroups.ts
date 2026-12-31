import type { State } from "../api";

export function eventGroups(events: State["events"]) {
  const groups: State["events"][] = [];
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i];
    const group = groups.at(-1);
    if (
      (event.kind === "deliver" || event.kind === "delivery") &&
      group?.[0].kind === event.kind &&
      group[0].message === event.message
    ) {
      group.push(event);
    } else {
      groups.push([event]);
    }
  }
  return groups;
}
