import { Assets, Container, Sprite, type Spritesheet, type Texture } from "pixi.js";
import { project } from "./isoGeometry";
import type { FloorTile } from "./mapLayout";
import type { Snapshot } from "./types";

const root = "/assets/iso-v080-library/";
export const libraryKitEnabled = () => new URLSearchParams(location.search).get("library") === "furnished";

export async function loadLibraryKit() {
  return (await Assets.load<Spritesheet>(root + "library-atlas.json")).textures;
}

export function libraryTile(tile: FloorTile, kind: Snapshot["rooms"][number]["kind"] | "control" | undefined) {
  const seed = (Math.imul(tile.x, 0x9e3779b1) ^ Math.imul(tile.y, 0x85ebca77)) >>> 0;
  const variant = seed % 3;
  const material = tile.corridor ? "sandstone"
    : kind === "catalog" ? "timber"
    : kind === "control" ? "jade"
    : kind === "ruins" ? "travertine"
    : kind === "base" && Math.abs(tile.x) > 2 && Math.abs(tile.y) > 2 ? "slate"
    : "limestone";
  return `library-${material}-${variant}`;
}

type Placement = { key: string; x: number; y: number; z?: number };
const placements: Record<string, readonly Placement[]> = {
  "room-0": [
    {key:"desk",x:-2.65,y:2.15},
    {key:"chair",x:-1.85,y:2.85},
    {key:"planter",x:2.55,y:2.65},
  ],
  "room-1": [
    {key:"chest",x:9.9,y:2.1},
    {key:"planter",x:10.7,y:1.5},
  ],
  "room-3": [
    {key:"shelf",x:-10.75,y:8.15},
    {key:"chest",x:-10.65,y:9.68},
    {key:"desk",x:-5.75,y:8.05},
    {key:"books",x:-5.75,y:8.12,z:.40},
    {key:"chair",x:-5.65,y:8.95},
    {key:"planter",x:-5.7,y:10.0},
  ],
  "room-5": [
    {key:"lectern",x:1.65,y:-8.6},
    {key:"chest",x:-1.7,y:-7.15},
  ],
};

export function paintLibraryFurniture(entities: Container, snapshot: Snapshot, textures: Record<string,Texture>) {
  if (snapshot.worldMap?.version !== "library-v5.0") return;
  for (const room of snapshot.worldMap.rooms) {
    for (const p of placements[room.id] ?? []) {
      const texture = textures["library-" + p.key];
      const sprite = new Sprite(texture);
      sprite.anchor.copyFrom(texture.defaultAnchor!);
      sprite.position.copyFrom(project(p.x,p.y,p.z));
      sprite.zIndex = project(p.x,p.y).y + (p.z ? 8 : 0);
      sprite.eventMode = "none";
      sprite.label = `decor:kit:${room.id}:${p.key}`;
      entities.addChild(sprite);
    }
  }
}
