import { project, type Rect } from "./model";

export type Brush = CanvasRenderingContext2D;
type Texture =
  | "limestone"
  | "sandstone"
  | "travertine"
  | "slate"
  | "timber"
  | "jade";
export type Art = Awaited<ReturnType<typeof loadArt>>;

async function image(url: string) {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

// #309 inlines these PNGs in rooms.css. Resolve its two portrait variants
// on the canvas fallback nodes so the lazy JS chunk doesn't bundle them again.
function portrait(
  canvas: HTMLCanvasElement,
  variant: string,
  key: "--figure" | "--cape",
) {
  const el = canvas.querySelector(`.sc-portrait.${variant}`)!;
  const css = getComputedStyle(el).getPropertyValue(key).trim();
  const url = /^url\(["']?([^"']+?)["']?\)$/.exec(css)?.[1];
  if (!url) throw Error("无法读取战区角色贴图");
  return image(url);
}

export async function loadArt(canvas: HTMLCanvasElement) {
  const [atlas, scout, guard, cape] = await Promise.all([
    image("/assets/iso-v080-library/library-atlas.webp"),
    portrait(canvas, "gatherer", "--figure"),
    portrait(canvas, "guard", "--figure"),
    portrait(canvas, "gatherer", "--cape"),
  ]);
  // Unproject three hand-painted diamonds per material into a repeating
  // square swatch once, not thousands of drawImage calls per gesture.
  const cache = new Map<Texture, CanvasPattern>();
  function stone(name: Texture) {
    const cached = cache.get(name);
    if (cached) return cached;
    const index =
      [
        "limestone",
        "sandstone",
        "travertine",
        "slate",
        "timber",
        "jade",
      ].indexOf(name) * 3;
    const tile = document.createElement("canvas");
    tile.width = tile.height = 256;
    const c = tile.getContext("2d")!;
    for (let i = 0; i < 16; i++) {
      const n = index + [0, 2, 1, 2, 1, 0, 2, 0, 2, 1, 0, 1, 1, 0, 2, 0][i];
      c.save();
      c.translate((i % 4) * 64, Math.floor(i / 4) * 64);
      c.beginPath();
      c.rect(0, 0, 64, 64);
      c.clip();
      c.transform(0.53, -0.53, 1.06, 1.06, 32, 32);
      c.drawImage(
        atlas,
        2 + (n % 8) * 132,
        206 + Math.floor(n / 8) * 76,
        128,
        64,
        -64,
        -32,
        128,
        64,
      );
      c.restore();
      c.strokeStyle = "#20192040";
      c.strokeRect((i % 4) * 64, Math.floor(i / 4) * 64, 64, 64);
    }
    const pattern = c.createPattern(tile, "repeat")!;
    pattern.setTransform(new DOMMatrix().scale(1000 / 64));
    cache.set(name, pattern);
    return pattern;
  }
  return { atlas, scout, guard, cape, stone };
}

export function path(c: Brush, ...points: number[]) {
  c.beginPath();
  c.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
}
export function line(
  c: Brush,
  color: string,
  width: number,
  ...points: number[]
) {
  path(c, ...points);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}
export function glow(
  c: Brush,
  x: number,
  y: number,
  rx: number,
  ry: number,
  color: string,
) {
  c.save();
  c.translate(x, y);
  c.scale(rx, ry);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, color);
  g.addColorStop(1, "transparent");
  c.fillStyle = g;
  c.fillRect(-1, -1, 2, 2);
  c.restore();
}
export function rect(c: Brush, { x, y }: Rect) {
  c.rect(x[0], y[0], x[1] - x[0], y[1] - y[0]);
}
export function plane(c: Brush, z: number) {
  c.transform(0.064, 0.032, -0.064, 0.032, 0, project({ x: 0, y: 0, z }).y);
}
