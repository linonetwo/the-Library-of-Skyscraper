import { Assets, type Spritesheet } from "pixi.js";
import type { FloorTile } from "./mapLayout";
import type { Snapshot } from "./types";

/** Candidate: the v5 training spawn keeps the authority's existing layout. */
const preview = () => new URLSearchParams(window.location.search).get("library");
export const paperGroveEnabled = () => preview() === "paper-grove";
export const courtyardPreviewEnabled = () => preview() === "furnished" || paperGroveEnabled();

export async function loadCourtyardAtlas() {
  return (await Assets.load<Spritesheet>(
    "/assets/iso-v080-library/library-atlas.json",
  )).textures;
}

export const courtyardMap = (snapshot: Snapshot) =>
  snapshot.worldMap?.version === "library-v5.0";

export function courtyardFloor(tile: FloorTile) {
  const paperGrove = tile.roomId === "room-1" && paperGroveEnabled();
  if (tile.roomId !== "room-0" && !paperGrove) return undefined;
  const wood = !tile.corridor && tile.x <= -2 && tile.y <= -2;
  const variant = ((Math.imul(tile.x, 0x9e3779b1) ^ Math.imul(tile.y, 0x85ebca77)) >>> 0) % 3;
  // Set the real resource cache against a warm work surface. The darker seam
  // connects the two actual doors to the approach face, clear of the shelf bay.
  const resourcePad = tile.x >= 7 && tile.x <= 9 && tile.y >= -1 && tile.y <= 1;
  const approach = (tile.x < 7 && Math.abs(tile.y) <= 1) ||
    (tile.y < -1 && Math.abs(tile.x - 8) <= 1);
  const material = tile.corridor || (paperGrove && approach) ? "sandstone"
    : paperGrove ? (resourcePad ? "travertine" : "limestone")
    : wood ? "timber" : "limestone";
  return `library-${material}-${variant}`;
}

/** All three replacements occupy the same blocked centers as the server shelves. */
export const courtyardFurniture: Readonly<Record<string, string>> = {
  "room-0-shelf-1": "library-shelf",
  "room-0-shelf-2": "library-chair",
  "room-0-shelf-3": "library-desk",
};

const paperGroveFurniture: Readonly<Record<string, string>> = {
  "room-1-shelf-1": "library-shelf",
  "room-1-shelf-2": "library-planter",
  "room-1-shelf-3": "library-lectern",
};

export function furnishedProp(id: string) {
  return courtyardFurniture[id] ?? (paperGroveEnabled() ? paperGroveFurniture[id] : undefined);
}
