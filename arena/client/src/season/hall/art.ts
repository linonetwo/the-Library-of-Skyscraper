import { project, type Rect } from "./model";
import ready from "../../spells/demo/cast-cels.webp";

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

// The first cell is a side-on resting pose with a wand, not an attack.
// Recolour only the copper hair and ochre mantle; keep skin, ink and the
// original light/shade relationships. Never edit the shared sheet.
function scoutPose(sheet: HTMLImageElement) {
  const cel = document.createElement("canvas");
  cel.width = 180;
  cel.height = 380;
  const c = cel.getContext("2d")!;
  c.drawImage(sheet, 153, 40, 180, 380, 0, 0, 180, 380);
  const pixels = c.getImageData(0, 0, 180, 380);
  const p = pixels.data;
  for (let i = 0; i < p.length; i += 4) {
    const x = (i / 4) % 180,
      y = Math.floor(i / 720);
    const r = p[i],
      g = p[i + 1],
      b = p[i + 2];
    if (!p[i + 3] || r < 68) continue;
    if (
      y < 105 &&
      r > 1.29 * g &&
      r > b * 1.4 &&
      (x < 88 || y < 44 || g < 108)
    ) {
      p[i] = g * 0.84;
      p[i + 1] = g * 1.27;
      p[i + 2] = g * 1.5;
    } else if (
      y >= 99 &&
      y < 196 &&
      g > 1.26 * b &&
      r > g &&
      r < 1.52 * g &&
      b < 0.56 * r
    ) {
      p[i] = 0.42 * g;
      p[i + 1] = g;
      p[i + 2] = 0.98 * r;
    }
  }
  c.putImageData(pixels, 0, 0);
  return cel;
}

// Shift only the red cloth of peer.png to amethyst, once at load time.
// Keep its registered size, alpha, gold piping, hands and lantern pose.
function sentry(guard: HTMLCanvasElement) {
  const copy = document.createElement("canvas");
  copy.width = guard.width;
  copy.height = guard.height;
  const c = copy.getContext("2d")!;
  c.drawImage(guard, 0, 0);
  const cloth = c.getImageData(0, 104, copy.width, 90);
  const p = cloth.data;
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i],
      g = p[i + 1],
      b = p[i + 2];
    if (r > 1.7 * g && g < 1.65 * b) {
      p[i] = 0.72 * r;
      p[i + 1] = g * 1.1;
      p[i + 2] = r * 1.12;
    }
  }
  c.putImageData(cloth, 0, 104);
  return copy;
}

export async function loadArt(canvas: HTMLCanvasElement) {
  const [atlas, gatherer, guard, cape, sheet] = await Promise.all([
    image("/assets/iso-v080-library/library-atlas.webp"),
    portrait(canvas, "gatherer", "--figure"),
    portrait(canvas, "guard", "--figure"),
    portrait(canvas, "gatherer", "--cape"),
    image(ready),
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
  // Register a narrow ink contour and a warm reflected edge on each whole
  // silhouette once. Do not blur or offset the three bodies while walking.
  function outlined(
    body: HTMLImageElement | HTMLCanvasElement,
    accessory?: HTMLImageElement,
  ) {
    const fig = document.createElement("canvas");
    fig.height = 380;
    fig.width = Math.round((body.width * fig.height) / body.height);
    const ink = fig.getContext("2d")!;
    ink.imageSmoothingQuality = "high";
    function outline(width: number, tint: string) {
      const layer = document.createElement("canvas");
      layer.width = fig.width;
      layer.height = fig.height;
      const brush = layer.getContext("2d")!;
      for (let i = 0; i < 8; i++) {
        const theta = (i * Math.PI) / 4;
        const dx = Math.cos(theta) * width;
        const dy = Math.sin(theta) * width;
        brush.drawImage(body, dx, dy, fig.width, fig.height);
        if (accessory)
          brush.drawImage(accessory, dx, dy, fig.width, fig.height);
      }
      brush.globalCompositeOperation = "source-in";
      brush.fillStyle = tint;
      brush.fillRect(0, 0, fig.width, fig.height);
      ink.drawImage(layer, 0, 0);
    }
    outline(3.0, "#221421ba");
    outline(1.9, "#ffde9ab0");
    ink.drawImage(body, 0, 0, fig.width, fig.height);
    if (accessory) ink.drawImage(accessory, 0, 0, fig.width, fig.height);
    return fig;
  }
  const defender = outlined(guard);
  return {
    atlas,
    scout: outlined(scoutPose(sheet)),
    gatherer: outlined(gatherer, cape),
    guard: defender,
    sentry: sentry(defender),
    stone,
  };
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
