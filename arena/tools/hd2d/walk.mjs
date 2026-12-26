import { pack } from "./pack-cycle.mjs";

// 384x576 MiniMax H3 study: second full cycle, same boot leading at 31 and 62.
const [, , input, output] = process.argv;
pack(input, output, {
  start: 31, end: 62, fps: 24, count: 16, columns: 4,
  width: 256, height: 384, key: "0x889ba7", pivot: [128, 373],
});
