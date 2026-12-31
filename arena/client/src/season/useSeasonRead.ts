import { useEffect, useState } from "react";
import { endpoint, request, type Seat } from "./api";

// An absent path means the user hasn't asked for this resource yet.
export function useSeasonRead<T>(seat: Seat, path?: string) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    seat: Seat;
    path: string;
    attempt: number;
    data?: T;
    error?: Error;
  }>();
  useEffect(() => {
    if (!path) return;
    let live = true;
    const key = { seat, path, attempt };
    request<T>(endpoint(seat.seasonId) + path, seat).then(
      (data) => {
        if (live) setResult({ ...key, data });
      },
      (error) => {
        if (live) setResult({ ...key, error });
      },
    );
    return () => {
      live = false;
    };
  }, [seat, path, attempt]);
  const current =
    result?.seat === seat && result.path === path && result.attempt === attempt
      ? result
      : undefined;
  return {
    data: current?.data,
    error: current?.error,
    reload: () => setAttempt((n) => n + 1),
  };
}
