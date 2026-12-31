import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";
import type { Room } from "./api";

type Point = { x: number; y: number };
type View = Point & { scale: number };
export const position = ({ q, r }: Pick<Room, "q" | "r">): Point => ({
  x: (q + r / 2) * 164,
  y: r * 106,
});
const origin = { x: 0, y: 0 };
const limit = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(n, max));
function gesture(points: Map<number, Point>) {
  const [a, b = a] = points.values();
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    span: Math.hypot(a.x - b.x, a.y - b.y),
  };
}

export function useCamera(rooms: Room[], selected?: Room, opening?: Room) {
  const [entry] = useState(() => opening && position(opening));
  const viewport = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: innerWidth, h: innerHeight });
  const [view, setView] = useState<View | null>(null);
  const points = useRef(new Map<number, Point>()).current;
  const moved = useRef(false);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([{ contentRect }]) =>
      setSize({ w: contentRect.width, h: contentRect.height }),
    );
    observer.observe(viewport.current!);
    return () => observer.disconnect();
  }, []);

  const places = rooms.length ? rooms.map(position) : [origin];
  const xs = places.map((p) => p.x),
    ys = places.map((p) => p.y);
  const left = Math.min(...xs),
    right = Math.max(...xs),
    top = Math.min(...ys),
    bottom = Math.max(...ys);
  const fit = Math.max(
    0.08,
    Math.min(
      (size.w - 20) / (right - left + 164),
      (size.h - 20) / (bottom - top + 140),
      1.36,
    ),
  );
  const overview = { x: (right + left) / 2, y: (bottom + top) / 2, scale: fit };
  const readable = size.w < 650 ? 0.8 : 0.96;
  const current = view ?? (entry && fit < readable
    ? { ...entry, scale: readable }
    : overview);
  const focus = (p: Point) =>
    setView({ ...p, scale: size.w < 650 ? 0.86 : 1.08 });
  const narrow = innerWidth <= 650;
  useEffect(() => {
    setView(null);
  }, [narrow]);
  const q = selected?.q,
    r = selected?.r;
  useEffect(() => {
    if (q !== undefined && r !== undefined)
      setView((previous) => ({
        ...position({ q, r }),
        scale: Math.max(previous?.scale ?? 1, narrow ? 0.86 : 1.06),
      }));
  }, [q, r, narrow]);

  // Keep the point under the cursor or the centre of the pinch fixed in world space.
  function adjust(factor: number, from = origin, to = from) {
    setView((previous) => {
      const v = previous ?? current;
      const scale = limit(v.scale * factor, Math.min(fit, 0.5), 2.25);
      return {
        scale,
        x: limit(v.x + from.x / v.scale - to.x / scale, left, right),
        y: limit(v.y + from.y / v.scale - to.y / scale, top, bottom),
      };
    });
  }
  function point(e: { clientX: number; clientY: number }) {
    const rect = viewport.current!.getBoundingClientRect();
    return {
      x: e.clientX - rect.left - rect.width / 2,
      y: e.clientY - rect.top - rect.height / 2,
    };
  }
  const end = (e: PointerEvent) => points.delete(e.pointerId);
  const events = {
    onPointerDown(e: PointerEvent) {
      if (e.button !== 0 || points.size >= 2) return;
      moved.current = points.size > 0;
      points.set(e.pointerId, point(e));
      // Capture on the hit tile so a tap still clicks its button.
      (e.target as Element).setPointerCapture(e.pointerId);
    },
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
    onPointerMove(e: PointerEvent) {
      if (!points.has(e.pointerId)) return;
      const before = gesture(points);
      const next = point(e);
      if (
        !moved.current &&
        Math.hypot(next.x - before.x, next.y - before.y) < 6
      )
        return;
      moved.current = true;
      points.set(e.pointerId, next);
      const after = gesture(points);
      adjust(
        before.span > 4 && after.span > 4 ? after.span / before.span : 1,
        before,
        after,
      );
    },
    onWheel(e: React.WheelEvent) {
      adjust(Math.exp(-limit(e.deltaY, -100, 100) * 0.002), point(e));
    },
  };
  return {
    viewport,
    events,
    moved,
    current,
    focus,
    adjust,
    fitAll: () => setView(overview),
  };
}
