import type { State } from "../../api";
import { blinkAt, type Personal } from "./blink.ts";
import { isCover, type Cover } from "../cover.ts";
import { project, rise, type HallView, type Point } from "../model.ts";

type Cost = { cargo: number; compute: number };
type Page = {
  key: string;
  expiresAtTick: number;
  identifiedAtTick: number | null;
  recipe: (Cost & { supplies: number }) | null;
};
type Shelf = {
  shelfId: string;
  roomId: string;
  edgeId: string;
  position: Point;
  experimentCost: number;
  candidate: Page | null;
};
export type Receipt = {
  tick: number;
  actorId: string;
  shelfId: string;
  action: "scanShelf" | "identifyShelf" | "invokePage";
  key: string | null;
  submittedKey?: string | null;
  recipe?: Page["recipe"];
  expiresAtTick: number | null;
  blockedReason: string | null;
  spent: Cost;
  supplies: number;
};
export type Pages = { shelves: readonly Shelf[]; receipts: readonly Receipt[] };
export type HallState = State & Personal & { pages?: Pages };

// A room designation isn't a shelf. Join the personal view to this exact
// piece of scenery, and lose the entry immediately if either view loses it.
export function shelfIn(view: HallView, state: HallState) {
  const { pages, player, season } = state;
  const shelf = pages?.shelves.find(
    (s) =>
      s.roomId === view.roomId &&
      s.shelfId === view.roomId &&
      s.edgeId === "hall:west",
  );
  if (!pages || !shelf) return;
  const { x, y, z } = shelf.position;
  const rack = view.furniture.find(
    (f): f is Cover =>
      f.kind === "Archive" &&
      f.cover === shelf.edgeId &&
      isCover(f) &&
      f.x === x &&
      f.y === y &&
      f.z === z,
  );
  if (!rack) return;
  const readers = state.actors.filter(
    (a) =>
      a.roomId === shelf.roomId &&
      a.owner === player.id &&
      a.hp > 0 &&
      view.actors.some(
        (b) => b.id === a.id && b.owner === player.id && b.hp > 0,
      ),
  );
  if (!readers.length) return;
  const tick = Math.max(view.tick, season.tick);
  const page =
    shelf.candidate && shelf.candidate.expiresAtTick > tick
      ? shelf.candidate
      : null;
  const recipe =
    page?.identifiedAtTick != null && page.identifiedAtTick <= tick
      ? page.recipe
      : null;
  const receipts = pages.receipts.filter(
    (r) => r.shelfId === shelf.shelfId && r.tick <= tick,
  );
  return {
    rack,
    blink: blinkAt(state, shelf.shelfId),
    readers,
    page,
    recipe,
    receipts,
    tick,
    id: shelf.shelfId,
    cost: shelf.experimentCost,
  };
}
export type ShelfInfo = NonNullable<ReturnType<typeof shelfIn>>;

export type Reading = { start: number; receipt: Receipt };
export const readingMs = 1100;

// Receipts persist until the next result. Showing a shelf, reconnecting,
// or merely changing zoom must not play back that history.
export function nextReading(
  before: ShelfInfo | undefined,
  info: ShelfInfo | undefined,
  active: Reading | undefined,
  now: number,
): Reading | undefined {
  if (
    !before ||
    !info ||
    before.id !== info.id ||
    info.tick < before.tick ||
    info.tick - before.tick > 2
  )
    return;
  const latest = info.receipts.find(
    (r) =>
      r.tick >= info.tick - 1 &&
      r.blockedReason === null &&
      (r.action !== "invokePage" || r.supplies > 0) &&
      (r.action !== "identifyShelf" || r.spent.cargo === info.cost) &&
      info.readers.some((a) => a.id === r.actorId) &&
      !before.receipts.some(
        (p) => p.tick === r.tick && p.actorId === r.actorId,
      ),
  );
  if (latest) return { start: now, receipt: latest };
  if (
    active &&
    now - active.start < readingMs &&
    info.receipts.some(
      (r) =>
        r.tick === active.receipt.tick && r.actorId === active.receipt.actorId,
    )
  )
    return active;
}

// The shelf crown uses the same height and projected centre as bookcase.ts.
// Never pin a label to a hidden floor or clamp it to the edge of the screen.
export function pinAt(
  rack: Cover,
  eye: Point,
  zoom: number,
  width: number,
  height: number,
) {
  if (eye.z !== rack.z) return;
  const p = project(rack),
    o = project(eye);
  const x = width / 2 + (p.x - o.x) * zoom;
  const y = height / 2 + (p.y - rack.size[2] * rise - o.y) * zoom;
  if (
    x < 31 ||
    x > width - 31 ||
    y < 121 ||
    y > height - 76 ||
    (x > width - 108 && y < 274)
  )
    return;
  return { x, y };
}
