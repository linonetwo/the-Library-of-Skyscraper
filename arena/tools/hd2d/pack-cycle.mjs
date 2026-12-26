import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { basename } from "node:path";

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
  const filter = [
    `select='${frames.map(({ frame }) => `eq(n,${frame})`).join("+")}'`,
    "format=rgba",
    `colorkey=${key}:0.068:0.04`,
    `scale=${width}:${height}:flags=lanczos`,
    `tile=${columns}x${rows}:nb_frames=${count}:color=black@0`,
  ].join(",");
  execFileSync(process.env.FFMPEG || "ffmpeg", [
    "-loglevel", "error", "-y", "-i", input, "-vf", filter,
    "-frames:v", "1", "-pix_fmt", "rgba", `${output}.png`,
  ], { stdio: "inherit" });
  const sheet = {
    image: `${basename(output)}.png`, width, height, pivot,
    sourceFps: fps, durationSeconds: (end - start) / fps, frames,
  };
  writeFileSync(`${output}.json`, `${JSON.stringify(sheet, null, 2)}\n`);
}
