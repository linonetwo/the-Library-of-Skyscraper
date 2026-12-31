import { glow, line, path, type Art, type Brush } from "./art";
import { project, rise, type Actor, type Furniture } from "./model";

// Atlas furniture shares a 64,172 foot pivot. Keep detail inside each
// furnishing rather than filling the server's empty slots or walkways.
export function furnishing(c: Brush, art: Art, f: Furniture) {
  const { x, y } = project(f);
  c.save();
  c.translate(x, y);
  glow(c, 0, 0, 111, 44, "#120c18ec");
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
      sprite(7, 1.48);
      break;
    case "WritingDesk":
      sprite(0, 1.34);
      sprite(1, 0.8, -45, -61);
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
      break;
  }
  c.restore();
}

export function actor(
  c: Brush,
  art: Art,
  a: Actor,
  own: boolean,
  focus: boolean,
) {
  const { x, y } = project(a);
  c.save();
  c.translate(x, y);
  glow(c, 0, 1, 66, 23, "#110916ef");
  const color = own ? "#7cffe4" : "#ff9980";
  c.beginPath();
  c.ellipse(0, 0, focus ? 45 : 33, focus ? 20 : 15, 0, 0, 2 * Math.PI);
  c.strokeStyle = color;
  c.lineWidth = focus ? 3 : 1.5;
  c.stroke();
  const h = 1820 * rise;
  const figure = a.role === "guard" ? art.guard : art.scout;
  const w = (h * figure.width) / figure.height;
  if (!own) c.scale(-1, 1);
  c.drawImage(figure, -w / 2, -h, w, h);
  if (a.role === "gatherer") c.drawImage(art.cape, -w / 2, -h, w, h);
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
