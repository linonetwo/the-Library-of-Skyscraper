import {
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type WheelEvent,
} from "react";
import {
  center,
  clamp,
  firstFocus,
  pan,
  project,
  rise,
  type Actor,
  type HallView,
  type Point,
} from "./model";
import { paint } from "./paint";
import { flightFrame } from "./bolt/framing";
import { framing, bodySizes } from "./framing";
import { advance, sample, type Motion, type Pose } from "./motion";
import { duration } from "./combat";
import type { Art } from "./art";
import { loadStaff, type Staff } from "./ink/staff";
import {
  nextReading,
  pinAt,
  readingMs,
  type ShelfInfo,
  type Reading,
} from "./pages/shelf";

type XY = Omit<Point, "z">;
type Target = { id: string } | Point;
type Lens = { target: Target; scale: number };

function gesture(points: Map<number, XY>) {
  const [a, b = a] = points.values();
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    span: Math.hypot(a.x - b.x, a.y - b.y),
  };
}

export function useLens(
  v: HallView,
  player: string,
  tickMs: number,
  art?: Art,
  shelf?: ShelfInfo,
  season?: string,
) {
  const rack = shelf?.rack;
  const previous = useRef<ShelfInfo | undefined>(undefined);
  const turning = useRef<Reading | undefined>(undefined);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pin = useRef<HTMLButtonElement>(null);
  const motion = useRef<Motion | undefined>(undefined);
  const [staff, setStaff] = useState<Staff>();
  const display = useRef<{ focus: Point; actors: Pose[]; zoom: number } | undefined>(
    undefined,
  );
  const pointers = useRef(new Map<number, XY>()).current;
  const moved = useRef(false);
  const [size, setSize] = useState({ w: innerWidth, h: innerHeight });
  const [lens, setLens] = useState<Lens>(() => {
    const first = firstFocus(v, player);
    return { target: first ? { id: first.id } : center(v, 0), scale: 1 };
  });
  const target = lens.target;
  const following =
    "id" in target
      ? (v.actors.find((a) => a.id === target.id) ?? firstFocus(v, player))
      : undefined;
  const focus = "id" in target ? (following ?? center(v, 0)) : target;
  const floor = Math.floor(focus.z / v.storey);
  const near = clamp(Math.min(size.w / 1020, size.h / 640), 1.08, 1.55);
  const fit = Math.min(
    (size.w - 36) / ((v.width + v.depth) * 0.064),
    (size.h - 166) /
      ((v.width + v.depth) * 0.032 + v.storey * rise * (floor + 1)),
  );
  const minZoom = Math.max(0.05, fit);
  const nominal = near * lens.scale;
  useLayoutEffect(() => {
    const el = canvas.current!;
    const resize = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = el;
      const ratio = Math.min(devicePixelRatio, 2);
      el.width = Math.round(w * ratio);
      el.height = Math.round(h * ratio);
      setSize({ w, h });
    });
    resize.observe(el);
    return () => resize.disconnect();
  }, []);
  useLayoutEffect(() => {
    motion.current = advance(
      v,
      motion.current,
      performance.now(),
      tickMs,
      player,
      season,
    );
  }, [v, tickMs, player, season]);
  useLayoutEffect(() => {
    const track = motion.current;
    if (
      staff ||
      !track ||
      (!track.casts.some((c) => c.caster) &&
        !track.folds.length &&
        !track.weave.casts.length &&
        !track.bolts.some((b) => b.seq <= 1))
    )
      return;
    let live = true;
    loadStaff().then(
      (rig) => {
        if (live) setStaff(() => rig);
      },
      (error) => console.warn("法杖加载失败", error),
    );
    return () => {
      live = false;
    };
  }, [v, staff]);
  useLayoutEffect(() => {
    if (!art) return;
    const track = motion.current!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const bars = canvas.current!.parentElement!.querySelectorAll(".sh-bar");
    const hud = Array.from(bars, (bar) => {
      const { x, y, width: w, height: h } = bar.getBoundingClientRect();
      return { x, y, w, h };
    });
    const reading = (turning.current = reduced
      ? undefined
      : nextReading(
          previous.current,
          shelf,
          turning.current,
          performance.now(),
        ));
    previous.current = shelf;
    const weave = track.weave;
    const spell =
      track.casts.length > 0 ||
      track.folds.length > 0 ||
      track.bolts.length > 0 ||
      weave.casts.length > 0;
    const movingNet =
      !reduced &&
      (weave.entering.size > 0 ||
        weave.fields.some(
          (n) => n.startTick === v.tick || n.untilTick === v.tick + 1,
        ));
    const action = Math.max(track.duration, track.hits.length ? duration : 0);
    const end = Math.max(
      track.start + Math.max(action, spell || movingNet ? tickMs : 0),
      reading ? reading.start + readingMs : 0,
    );
    let frame: number,
      last = -Infinity;
    const draw = (now: number) => {
      // Each spell has at most 16 samples per band. Don't repaint the
      // whole hall at display frequency for a stationary party.
      if (
        (spell || reading || movingNet) &&
        now < end &&
        now >= track.start + action &&
        now - last < 1000 / 24
      ) {
        frame = requestAnimationFrame(draw);
        return;
      }
      last = now;
      const c = canvas.current?.getContext("2d");
      if (!c || !c.canvas.width || !c.canvas.height) return;
      const actors = sample(track, now);
      const tracked = following && actors.find((a) => a.id === following.id);
      const framed = tracked ? framing(v, actors, tracked) : focus;
      const time = v.tick + clamp((now - track.start) / tickMs, 0, 1);
      const shot = tracked && flightFrame(v, track.bolts, tracked, framed, nominal, size, time, reduced);
      const eye = shot?.focus ?? framed;
      const zoom = shot?.zoom ?? nominal;
      display.current = { focus: eye, actors, zoom };
      if (rack && pin.current) {
        const anchor = pinAt(rack, eye, zoom, size.w, size.h);
        pin.current.hidden = !anchor;
        if (anchor)
          pin.current.style.transform = `translate(${anchor.x}px, ${anchor.y}px) translate(-50%, -100%)`;
      }
      paint(
        c,
        art,
        { ...v, actors },
        {
          focus: eye,
          window: shot?.window,
          player,
          scale: zoom,
          following: following?.id,
          hits: track.hits,
          reduced,
          hud,
          reading:
            reading && rack && eye.z === rack.z
              ? { ...reading, rack }
              : undefined,
          ink:
            spell || weave.fields.length
              ? {
                  weave,
                  bolts: track.bolts,
                  staff,
                  reduced,
                  casts: track.casts,
                  folds: track.folds,
                  time,
                }
              : undefined,
          now,
        },
      );
      if (now < end) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [art, v, lens, size, player, season, tickMs, staff, shelf]);

  const follow = (a?: Actor) =>
    setLens({ target: a ? { id: a.id } : center(v, 0), scale: 1 });
  function locateShelf() {
    if (!rack) return;
    // Leave room for a bottom sheet on narrow screens. Stay in the real
    // section, not on a synthetic elevated point above the cupboard.
    const narrow = size.w < 760;
    const base = clamp(size.h * (narrow ? 0.44 : 0.62), 200, size.h - 86);
    const mag = Math.min(
      near,
      (base - 135) / (rack.size[2] * rise),
      narrow ? size.w / 365 : 1.5,
    );
    const offset = narrow
      ? Math.min(0.15 * size.w, size.w / 2 - 110)
      : clamp(620 - size.w / 2, 112, 225);
    setLens({
      target: pan(v, rack, -offset / mag, (size.h / 2 - base) / mag),
      scale: mag / near,
    });
  }
  const changeFloor = (n: number) =>
    setLens((l) => ({
      ...l,
      target: { x: focus.x, y: focus.y, z: n * v.storey },
    }));
  const fitAll = () =>
    setLens({
      target: pan(v, center(v, floor), 0, ((floor - 1) * v.storey * rise) / 2),
      scale: minZoom / near,
    });
  function adjust(factor: number, from?: XY, to = from) {
    setLens((prev) => {
      const old = from && "id" in prev.target
        ? (display.current?.zoom ?? prev.scale * near)
        : prev.scale * near;
      const next = clamp(old * factor, minZoom, near * 2.2);
      const target =
        from && to
          ? pan(
              v,
              "id" in prev.target
                ? (display.current?.focus ?? focus)
                : prev.target,
              from.x / old - to.x / next,
              from.y / old - to.y / next,
            )
          : prev.target;
      return { target, scale: next / near };
    });
  }
  function local(e: { clientX: number; clientY: number }) {
    const r = canvas.current!.getBoundingClientRect();
    return {
      x: e.clientX - r.left - r.width / 2,
      y: e.clientY - r.top - r.height / 2,
    };
  }
  function pick(p: XY) {
    const current = display.current ?? { focus, actors: v.actors, zoom: nominal };
    const zoom = current.zoom;
    const eye = project(current.focus);
    const sizes = bodySizes(current.actors, following?.id);
    const hit = current.actors
      .filter(
        (a) =>
          Math.floor(a.z / v.storey) === Math.floor(current.focus.z / v.storey),
      )
      .map((a) => {
        const foot = project(a);
        const dx = (foot.x - eye.x) * zoom - p.x;
        const body = sizes.get(a.id) ?? 1;
        const dy = (foot.y - eye.y - 68 * body) * zoom - p.y;
        return {
          a,
          distance: Math.hypot(
            dx / Math.max(22, 40 * zoom * body),
            dy / Math.max(22, 83 * zoom * body),
          ),
        };
      })
      .sort((a, b) => a.distance - b.distance)[0];
    if (hit && hit.distance <= 1) follow(hit.a);
  }
  const release = (e: PointerEvent) => pointers.delete(e.pointerId);
  const events = {
    onPointerDown(e: PointerEvent) {
      if (e.button !== 0 || pointers.size >= 2) return;
      moved.current = pointers.size > 0;
      pointers.set(e.pointerId, local(e));
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e: PointerEvent) {
      if (!pointers.has(e.pointerId)) return;
      const before = gesture(pointers);
      const p = local(e);
      if (!moved.current && Math.hypot(p.x - before.x, p.y - before.y) < 5)
        return;
      moved.current = true;
      pointers.set(e.pointerId, p);
      const after = gesture(pointers);
      adjust(
        before.span > 4 && after.span > 4 ? after.span / before.span : 1,
        before,
        after,
      );
    },
    onPointerUp(e: PointerEvent) {
      if (pointers.has(e.pointerId) && !moved.current) pick(local(e));
      release(e);
    },
    onLostPointerCapture: release,
    onPointerCancel: release,
    onWheel(e: WheelEvent) {
      adjust(Math.exp(-clamp(e.deltaY, -140, 140) * 0.002), local(e));
    },
  };
  return {
    canvas,
    pin,
    locateShelf,
    events,
    following,
    floor,
    follow,
    changeFloor,
    adjust,
    fitAll,
  };
}
