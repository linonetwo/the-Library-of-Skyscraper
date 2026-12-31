import { line, path, type Art, type Brush } from "./art";
import type { HallView } from "./model";

// Brass straps, oak parquet and stone joints. All dimensions are in floor
// millimetres and stay inside the existing walkable deck's clip.
function boss(c: Brush, x: number, y: number, r: number) {
  c.save();
  c.translate(x, y);
  for (const [fraction, tint] of [
    [1, "#3b2a24"],
    [0.92, "#cc9c5e"],
    [0.83, "#344445"],
    [0.64, "#816344"],
    [0.59, "#283838"],
  ] as const) {
    const d = fraction * r;
    c.fillStyle = tint;
    c.fillRect(-d, -d, 2 * d, 2 * d);
  }
  for (let i = 0; i < 4; i++) {
    c.rotate(Math.PI / 2);
    path(c, -r * 0.13, -r * 0.16, 0, -r * 0.72, r * 0.13, -r * 0.16, 0, 0);
    c.fillStyle = i % 2 ? "#c49154" : "#ebcb8e";
    c.fill();
  }
  c.restore();
}

function parquet(c: Brush, art: Art, length: number) {
  c.fillStyle = art.stone("slate");
  c.fillRect(-740, 0, 1480, length);
  c.fillStyle = "#29202abb";
  c.fillRect(-740, 0, 1480, length);
  for (const side of [-1, 1]) {
    c.save();
    c.scale(side, 1);
    c.fillStyle = art.stone("timber");
    c.fillRect(0, 0, 562, length);
    for (let y = 0; y < length; y += 500) {
      path(c, 0, y, 562, y + 306, 562, y + 807, 0, y + 501);
      c.fillStyle = y % 1000 ? "#bc823b22" : "#21141a42";
      c.fill();
      line(c, "#130f1470", 22, 0, y, 562, y + 306);
      line(c, "#cd9e634a", 10, 0, y + 15, 562, y + 321);
    }
    for (const [x, w, tint] of [
      [565, 28, "#946843"],
      [602, 11, "#e5be82"],
      [706, 30, "#d3a464"],
      [798, 18, "#53392c"],
    ] as const)
      line(c, tint, w, x, 0, x, length);
    for (let y = 240; y < length; y += 500) {
      c.fillStyle = "#d2a56a";
      c.fillRect(639, y, 31, 31);
    }
    c.restore();
  }
}

// Both landings on all three storeys reuse the same long strip. Cache
// chevrons and wear once rather than issuing hundreds of paths per frame.
const strips = new WeakMap<Art, { length: number; tile: HTMLCanvasElement }>();
function gallery(c: Brush, art: Art, length: number) {
  let saved = strips.get(art);
  if (saved?.length !== length) {
    const tile = document.createElement("canvas");
    tile.width = 224;
    tile.height = 2048;
    const brush = tile.getContext("2d")!;
    brush.scale(tile.width / 1750, tile.height / length);
    brush.translate(875, 0);
    parquet(brush, art, length);
    saved = { length, tile };
    strips.set(art, saved);
  }
  c.drawImage(saved.tile, -875, 0, 1750, length);
}

export function inlay(c: Brush, art: Art, v: HallView, level: number) {
  const { well, bridge, stairs } = v;
  const length = well.y[1] - well.y[0];
  const mid = (bridge.y[0] + bridge.y[1]) / 2;
  for (const i of [0, 1] as const) {
    const x = (well.x[i] + stairs[i].x[1 - i]) / 2;
    c.save();
    c.translate(x, well.y[0]);
    gallery(c, art, length);
    for (const end of [0, length]) {
      boss(c, 0, end, 406);
      for (const side of [-1, 1]) {
        const a = side * 1220;
        line(
          c,
          "#895c38",
          28,
          side * 865,
          end,
          a,
          end,
          a,
          end + (end ? -680 : 680),
        );
        boss(c, a, end, 97);
      }
    }
    for (const y of [length / 4, (3 * length) / 4]) boss(c, 0, y, 198);
    c.restore();
    // Narrow joints pick out the stair aprons against the stone.
    for (const y of stairs[i].y) {
      const edge = stairs[i].x[1 - i],
        sign = i ? -1 : 1;
      line(c, "#54423c98", 42, edge + sign * 150, y, x - sign * 790, y);
      line(c, "#d5b57d", 19, edge + sign * 150, y - 38, x - sign * 790, y - 38);
    }
    if (level !== 2) boss(c, x, mid, 515);
  }
}

export function bridgeTrim(c: Brush, v: HallView) {
  const b = v.bridge;
  for (const edge of b.x) {
    const x = edge + (edge < v.width / 2 ? 1 : -1) * 340;
    for (const off of [-154, 154])
      line(c, "#d4a96c", 28, x + off, b.y[0], x + off, b.y[1]);
    c.fillStyle = "#20192190";
    c.fillRect(x - 132, b.y[0], 264, b.y[1] - b.y[0]);
    for (let y = b.y[0] + 200; y < b.y[1]; y += 400) boss(c, x, y, 81);
  }
  for (const y of b.y) {
    const s = y < v.depth / 2 ? 1 : -1;
    const x = (b.x[0] + b.x[1]) / 2;
    for (const j of [-1, 1]) {
      path(
        c,
        x + j * 2500,
        y + s * 310,
        x + j * 460,
        y + s * 422,
        x + j * 282,
        y + s * 322,
      );
      c.fillStyle = "#dca75d";
      c.fill();
    }
    boss(c, x, y + s * 345, 138);
  }
}

// Aged seam keys at the intersections of the existing two-metre stone
// slabs. A four-metre swatch breaks up the large pale bays below the bridge.
let joints: CanvasPattern | undefined;
export function stoneJoints(c: Brush, width: number, depth: number) {
  if (!joints) {
    const tile = document.createElement("canvas");
    tile.width = tile.height = 512;
    const b = tile.getContext("2d")!;
    b.scale(512 / 4000, 512 / 4000);
    for (const x of [0, 2000, 4000])
      for (const y of [0, 2000, 4000]) {
        b.save();
        b.translate(x, y);
        for (let i = 0; i < 4; i++) {
          b.rotate(Math.PI / 2);
          line(b, "#54362c66", 14, 30, 380, 30, 135, 135, 30, 380, 30);
          line(b, "#ffe1a991", 9, 43, 368, 43, 142, 142, 43, 368, 43);
        }
        b.rotate(Math.PI / 4);
        b.fillStyle = "#564133b8";
        b.fillRect(-80, -80, 160, 160);
        b.fillStyle = x === 2000 || y === 2000 ? "#b4925f" : "#6a8178";
        b.fillRect(-61, -61, 122, 122);
        b.fillStyle = "#ffe8b491";
        b.fillRect(-24, -24, 48, 48);
        b.restore();
      }
    joints = c.createPattern(tile, "repeat")!;
    joints.setTransform(new DOMMatrix().scale(4000 / 512));
  }
  c.fillStyle = joints;
  c.fillRect(0, 0, width, depth);
}
