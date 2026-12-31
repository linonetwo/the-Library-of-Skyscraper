import { useEffect, useState } from "react";
import type { Seat } from "../api";
import { useSeasonRead } from "../useSeasonRead";
import type { Page } from "./decisions";

export function useTimeline(seat: Seat) {
  const [pages, setPages] = useState<Page[]>([]);
  const [index, setIndex] = useState(0);
  const before = pages[index - 1]?.nextBeforeTick;
  const path = `/timeline?limit=8${before == null ? "" : `&beforeTick=${before}`}`;
  const { data, error, reload } = useSeasonRead<Page>(
    seat,
    pages[index] ? undefined : path,
  );
  const mismatch =
    data &&
    (data.playerId !== seat.playerId || data.seasonId !== seat.seasonId);
  useEffect(() => {
    if (!data || mismatch) return;
    setPages((old) => {
      if (old[index]) return old;
      // Each mounted history belongs to one seat. Never fill in missing ticks.
      const seen = new Set(
        old.flatMap((page) => page.frames.map((f) => f.tick)),
      );
      const frames = [...data.frames].reverse().filter((f) => {
        if (seen.has(f.tick)) return false;
        seen.add(f.tick);
        return true;
      });
      return [...old, { ...data, frames }];
    });
  }, [data, index, mismatch]);
  function refresh() {
    setIndex(0);
    setPages([]);
    reload();
  }
  return {
    page: pages[index],
    index,
    setIndex,
    refresh,
    retry: reload,
    error: mismatch ? "席位与轨迹不一致" : error?.message,
  };
}
