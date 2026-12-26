import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { basename } from "node:path";

const ffmpeg = process.env.FFMPEG || "ffmpeg";

// Pick a single loop by its matching contact frames. The ending contact
// belongs to the next loop; including both would hold the foot for two frames.
export function cycle(start, end, count, columns, width, height) {
  return Array.from({ length: count }, (_, i) => ({
    frame: start + Math.round((end - start) * i / count),
    phase: i / count,
    x: i % columns * width,
    y: Math.floor(i / columns) * height,
  }));
}

export function pack(input, output, config) {
  const { start, end, fps, count, columns, width, height, key, pivot } = config;
  const frames = cycle(start, end, count, columns, width, height);
  const rows = Math.ceil(count / columns);
  const select = [
    `select='${frames.map(({ frame }) => `eq(n,${frame})`).join("+")}'`,
    "format=rgba",
    `colorkey=${key}:0.068:0.04`,
    `scale=${width}:${height}:flags=lanczos`,
  ].join(",");
  const frameBytes = width * height * 4;
  const pixels = execFileSync(ffmpeg, [
    "-loglevel", "error", "-i", input, "-vf", select, "-vsync", "0",
    "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1",
  ], { maxBuffer: frameBytes * count });

  // FFmpeg's tile filter pads a short video with transparent cells. Read the
  // actual soles before tiling, so a missing contact cannot become a pose.
  frames.forEach((entry, i) => {
    const start = i * frameBytes;
    const cell = pixels.subarray(start, start + frameBytes);
    const sole = cell.findLastIndex((value, n) => n % 4 === 3 && value >= 128);
    if (sole < 0) throw Error(`Missing silhouette at source frame ${entry.frame}`);
    entry.soleY = Math.floor(sole / (4 * width));
  });
  execFileSync(ffmpeg, [
    "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba",
    "-s", `${width}x${height}`, "-i", "pipe:0",
    "-vf", `tile=${columns}x${rows}:nb_frames=${count}:color=black@0`,
    "-frames:v", "1", `${output}.png`,
  ], { input: pixels });
  const sheet = {
    image: `${basename(output)}.png`, width, height, pivot,
    sourceFps: fps, durationSeconds: (end - start) / fps, frames,
  };
  writeFileSync(`${output}.json`, `${JSON.stringify(sheet, null, 2)}\n`);
}
