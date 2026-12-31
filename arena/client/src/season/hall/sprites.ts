import { glow, line, path, type Art, type Brush } from "./art";
import { project, rise, type Furniture } from "./model";
import type { Pose } from "./motion";
import type { Reaction } from "./effects";
import type { footing } from "./footing";
import type { silhouettes } from "./bolt/depth";

// Atlas furniture shares a 64,172 foot pivot. Keep detail inside each
// furnishing rather than filling the server's empty slots or walkways.
export function furnishing(c: Brush, art: Art, f: Furniture, depth: number) {
  const { x, y } = project(f);
  c.save();
  c.translate(x, y);
  const north = f.y < depth / 2;
  const bay = Math.floor(f.x / 6000);
  const detail = (bay + Number(north)) % 3;
  if (north && f.kind !== "SteamWall") c.scale(-1, 1);
  c.save();
  c.transform(1, -0.35, 0, 1, 0, 0);
  glow(c, 0, 2, 110, 41, "#120c18e0");
  glow(c, 0, 0, 76, 23, "#120c18ef");
  c.restore();
  function sprite(n: number, size: number, x = 0, y = 0) {
    c.drawImage(
      art.atlas,
      2 + n * 132,
      2,
      128,
      200,
      x - 64 * size,
      y - 172 * size,
      128 * size,
      200 * size,
    );
  }
  switch (f.kind) {
    case "Archive":
      sprite(7, detail === 1 ? 1.35 : 1.53);
      if (detail !== 2) {
        glow(c, -42, 30, 44, 14, "#150e15f0");
        sprite(detail === 0 ? 1 : 5, 0.85, -42, 28);
      }
      break;
    case "WritingDesk":
      sprite(0, 1.34);
      if (detail === 1) {
        glow(c, 54, 32, 42, 16, "#130c16ed");
        sprite(3, 0.93, 54, 32);
      } else {
        // Keep the book pile inside the front corner of the desktop.
        sprite(1, 0.61, -39, -59);
      }
      break;
    case "Settle":
      sprite(3, 1.25);
      sprite(5, 0.93, 47, 30);
      break;
    case "Lamp":
      sprite(4, 1.23);
      if (f.lit) {
        glow(c, -1, -65, 158, 150, "#ffae36a3");
        glow(c, -1, -65, 48, 65, "#fffecf");
      }
      break;
    case "SteamWall":
      c.transform(1, 0.5, 0, 1, 0, 0);
      c.fillStyle = "#26383b";
      c.fillRect(-63, -150, 126, 150);
      c.strokeStyle = "#ab7948";
      c.lineWidth = 5;
      c.strokeRect(-63, -150, 126, 150);
      for (const i of [-1, 0, 1]) {
        const a = i * 33,
          b = -60 + i * 27;
        for (const [width, color, offset] of [
          [23, "#201e27", 0],
          [18, "#ae6040", 0],
          [5, "#efbd76", -4],
        ] as const) {
          c.lineJoin = "round";
          line(
            c,
            color,
            width,
            a + offset,
            0,
            a + offset,
            b + offset,
            71,
            b + offset,
          );
        }
      }
      for (const dx of [-33, 0, 33]) {
        for (const y of [-12, -25])
          line(c, "#ddad72", 5, dx - 13, y, dx + 13, y);
      }
      c.beginPath();
      c.arc(-33, -49, 17, 0, Math.PI * 2);
      c.fillStyle = "#ba8248";
      c.fill();
      c.strokeStyle = "#42232a";
      c.lineWidth = 4;
      c.stroke();
      for (let i = 0; i < 6; i++) {
        const angle = (i * Math.PI) / 3;
        line(
          c,
          "#663035",
          3,
          -33,
          -49,
          -33 + Math.cos(angle) * 15,
          -49 + Math.sin(angle) * 15,
        );
      }
      break;
  }
  c.restore();
}

// On a crowded bridge the nearer character can hide both boots of the
// opposite lane. Keep a small readable badge above the whole silhouette.
function badge(c: Brush, y: number, own: boolean) {
  c.save();
  c.translate(0, y);
  c.lineJoin = "round";
  if (own) {
    c.beginPath();
    c.arc(0, 0, 6, 0, Math.PI * 2);
  } else {
    path(c, 0, -8, 8, 0, 0, 8, -8, 0);
    c.closePath();
  }
  c.strokeStyle = "#151222";
  c.lineWidth = 4;
  c.stroke();
  c.fillStyle = own ? "#86f4dd" : "#ff9467";
  c.fill();
  if (own) {
    c.beginPath();
    c.arc(0, 0, 3, 0, Math.PI * 2);
    c.fillStyle = "#113332";
    c.fill();
  } else line(c, "#571f21", 2.5, -3.5, 0, 3.5, 0);
  c.restore();
}

export function actor(
  c: Brush,
  art: Art,
  a: Pose,
  own: boolean,
  focus: boolean,
  contested: boolean,
  stair?: ReturnType<typeof footing>,
  reaction?: Reaction,
  record?: ReturnType<typeof silhouettes>["record"],
) {
  const { x, y } = project(a);
  c.save();
  c.imageSmoothingQuality = "high";
  c.translate(x, y);
  const walking = a.stride !== undefined;
  const phase =
    ((a.stride ?? 0) +
      (a.role === "guard" ? 0.36 : a.role === "scout" ? 0.68 : 0)) *
    2 *
    Math.PI;
  const slope = !!stair;
  const bob = walking ? 3 * Math.abs(Math.sin(phase)) : 0;
  const turn = reaction?.facing ?? a.facing ?? (own ? 1 : -1);
  c.save();
  if (stair) c.transform(1, stair.tilt, 0, 1 - 2 * stair.tilt, 0, 0);
  // A broad pool softens the inlay underneath the stance; the two
  // narrower contact shadows below follow the planted and swinging boots.
  glow(c, -5, 1, 51, 23, "#2415218c");
  glow(c, 0, 0, 37, 15, "#180e209e");
  if (focus) {
    c.beginPath();
    c.ellipse(0, 0, 34, 17, 0, 0, 2 * Math.PI);
    c.strokeStyle = own ? "#90ead2ab" : "#ffac89cb";
    c.lineWidth = 1.35;
    c.stroke();
  }
  c.restore();
  const h =
    (a.role === "guard" ? 1850 : a.role === "scout" ? 1740 : 1800) * rise;
  if (contested) badge(c, -h - (focus ? 33 : 14), own);
  const figure =
    a.role === "guard"
      ? art.guard
      : a.role === "gatherer"
        ? art.gatherer
        : art.scout;
  const w = (h * figure.width) / figure.height;
  function piece(
    ...rect: [number, number, number, number, number, number, number, number]
  ) {
    record?.(a, figure, c.getTransform(), rect);
    c.drawImage(figure, ...rect);
  }
  c.scale(turn, 1);
  const lean =
    reaction?.lean ?? (walking ? (slope ? 6 : 3) : a.role === "scout" ? 2 : 0);
  const cut = figure === art.scout ? 0.774 : 0.66;
  const joint = h * (1 - cut);
  // Boot centres measured from each existing full-height cel, relative to
  // its centre pivot. The carrying and lantern poses aren't symmetric.
  const heel =
    figure === art.guard
      ? [-0.2, 0.25]
      : figure === art.scout
        ? [-0.275, 0.225]
        : [-0.25, 0.275];
  // The sheet includes the entire silhouette; keep its upper body and cape
  // together. Shear each leg about the same seam, lifting only the swing leg.
  for (const side of [-1, 1]) {
    const sign = side * Math.cos(phase);
    const swing = walking ? sign * 11 : 0;
    const lift = walking
      ? Math.max(0, side * Math.sin(phase)) * (slope ? 11 : 6)
      : 0;
    const center =
      figure === art.guard ? 0.55 : figure === art.scout ? 0.49 : 0.54;
    const x = side < 0 ? 0 : center,
      fraction = side < 0 ? center : 1 - center;
    const toe = w * heel[side < 0 ? 0 : 1] + swing;
    const support = stair?.toe(turn * toe) ?? 0;
    const sole = support - lift;
    c.save();
    c.translate(toe, support);
    if (stair) {
      const tread = stair.contact(turn * toe);
      c.transform(1, turn * 0.5, 0, 1, 0, 0);
      c.beginPath();
      c.rect(-22, tread.start, 44, tread.depth);
      c.clip();
      c.transform(1, -turn * 0.15, 0, 1, 0, 0);
    }
    const shade = stair ? "#100716e2" : "#100716c8";
    glow(c, 0, 1, 21, 8, lift > 3 ? "#11081565" : shade);
    glow(c, 0, 0, 15, 4.8, lift > 3 ? "#100b1950" : "#06030af0");
    c.restore();
    c.save();
    c.translate(0, -joint - bob);
    c.transform(1, 0, swing / joint, (joint + sole + bob) / joint, 0, 0);
    piece(
      x * figure.width,
      figure.height * cut,
      figure.width * fraction,
      figure.height * (1 - cut),
      (x - 0.5) * w,
      0,
      w * fraction,
      joint,
    );
    c.restore();
  }
  c.translate(0, -joint - bob);
  c.transform(1, 0, -lean / (h - joint), 1, 0, 0);
  if (figure !== art.scout) {
    // A carrying loop sits under the near hand; the knuckles occlude it.
    c.save();
    const lamp = figure === art.guard;
    c.translate((lamp ? -0.37 : 0.46) * w, -h * (cut - (lamp ? 0.58 : 0.56)));
    c.rotate(walking ? Math.sin(phase) * 0.1 : 0);
    c.beginPath();
    c.arc(0, 8, lamp ? 6 : 8, Math.PI, 2 * Math.PI);
    c.strokeStyle = "#35202a";
    c.lineWidth = 3;
    c.stroke();
    c.strokeStyle = "#e4ae69";
    c.lineWidth = 1.5;
    c.stroke();
    if (lamp) {
      c.drawImage(art.atlas, 530, 2, 128, 200, -18, -7, 36, 56);
      glow(c, 0, 23, 13, 17, "#ffcc6499");
    } else {
      c.drawImage(art.atlas, 266, 2, 128, 200, -25, -42, 50, 78);
    }
    c.restore();
  }
  piece(
    0,
    0,
    figure.width,
    figure.height * cut,
    -w / 2,
    -h + joint,
    w,
    h - joint + 0.75,
  );
  c.translate(0, joint);
  if (focus) {
    path(c, -10, -h - 21, 0, -h - 9, 10, -h - 21);
    c.fillStyle = "#ffe098";
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = "#523628";
    c.stroke();
  }
  c.restore();
}
