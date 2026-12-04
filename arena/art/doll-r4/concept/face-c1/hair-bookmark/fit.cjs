const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require(process.env.PNG_LIB || 'pngjs');
const fit = require('./registration.json');
const read = name => PNG.sync.read(fs.readFileSync(path.join(__dirname, name)));
const write = (name, png) => fs.writeFileSync(path.join(__dirname, name), PNG.sync.write(png));
const face = read(fit.layerOrder[0]), hair = read('hair-original.png');
const size = { width: face.width, height: face.height };
const layer = new PNG(size), dressed = new PNG(size);
const [sx, , , sy, tx, ty] = fit.sourceToFaceAffine;

// Bilinear sampling in premultiplied alpha preserves the transparent face opening.
function sample(image, x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const rgba = [0, 0, 0, 0];
  for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
    const px = ix + dx, py = iy + dy;
    if (px < 0 || py < 0 || px >= image.width || py >= image.height) continue;
    const i = 4 * (px + py * image.width);
    const a = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy) * image.data[i + 3] / 255;
    for (let c = 0; c < 3; c++) rgba[c] += a * image.data[i + c];
    rgba[3] += a;
  }
  return rgba;
}

for (let y = 0; y < size.height; y++) for (let x = 0; x < size.width; x++) {
  const i = 4 * (x + y * size.width);
  const front = sample(hair, (x - tx) / sx, (y - ty) / sy);
  const a = front[3], b = face.data[i + 3] / 255, out = a + b * (1 - a);
  for (let c = 0; c < 3; c++) {
    if (a) layer.data[i + c] = Math.round(front[c] / a);
    if (out) dressed.data[i + c] = Math.round((front[c] + b * face.data[i + c] * (1 - a)) / out);
  }
  layer.data[i + 3] = Math.round(a * 255);
  dressed.data[i + 3] = Math.round(out * 255);
}
write('hair-registered.png', layer);
write('try-on.png', dressed);

for (const headHeight of [100, 33]) {
  const ratio = headHeight / (fit.chinY - fit.skullCrownY);
  const out = new PNG({ width: Math.ceil(1170 * ratio) + 4, height: Math.ceil(965 * ratio) + 4 });
  for (let y = 0; y < out.height; y++) for (let x = 0; x < out.width; x++) {
    const i = 4 * (x + y * out.width), rgba = [0, 0, 0, 0];
    for (let v = 0; v < 7; v++) for (let u = 0; u < 7; u++) {
      const color = sample(dressed, 20 + (x - 2 + (u + .5) / 7) / ratio, (y - 2 + (v + .5) / 7) / ratio);
      for (let c = 0; c < 4; c++) rgba[c] += color[c];
    }
    if (!rgba[3]) continue;
    for (let c = 0; c < 3; c++) out.data[i + c] = Math.round(rgba[c] / rgba[3]);
    out.data[i + 3] = Math.round(255 * rgba[3] / 49);
  }
  write(`try-on-${headHeight}.png`, out);
}
