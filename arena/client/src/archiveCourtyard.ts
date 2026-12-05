import { Assets, type Spritesheet } from "pixi.js";
import type { FloorTile } from "./mapLayout";
import type { Snapshot } from "./types";

/** Candidate: the v5 training spawn keeps the authority's existing layout. */
export const courtyardPreviewEnabled = () =>
  new URLSearchParams(window.location.search).get("library") === "furnished";

export async function loadCourtyardAtlas() {
  return (await Assets.load<Spritesheet>(
    "/assets/iso-v080-library/library-atlas.json",
  )).textures;
}

export const courtyardMap = (snapshot: Snapshot) =>
  snapshot.worldMap?.version === "library-v5.0";

export function courtyardFloor(tile: FloorTile) {
  if (tile.roomId !== "room-0") return undefined;
  const wood = !tile.corridor && tile.x <= -2 && tile.y <= -2;
  const variant = ((Math.imul(tile.x, 0x9e3779b1) ^ Math.imul(tile.y, 0x85ebca77)) >>> 0) % 3;
  return `library-${tile.corridor ? "sandstone" : wood ? "timber" : "limestone"}-${variant}`;
}

/** All three replacements occupy the same blocked centers as the server shelves. */
export const courtyardFurniture: Readonly<Record<string, string>> = {
  "room-0-shelf-1": "library-shelf",
  "room-0-shelf-2": "library-chair",
  "room-0-shelf-3": "library-desk",
};
