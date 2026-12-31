import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";

export async function authority(binary, data, shard, capacity = 256, options = {}) {
  const proc = spawn(binary, [], {
    env: { ...process.env, ARENA_SEASON_EDGE_KEY: options.edgeKey, ARENA_SEASON_SEAT_KEY: options.seatKey,
      ARENA_DATA_DIR: data, ARENA_BIND_ADDR: "127.0.0.1",
      ARENA_PORT: options.port ?? "0", ARENA_SEASON_PROFILE: "test", ARENA_SEASON_SHARD: String(shard),
      ARENA_SEASON_CAPACITY: String(capacity), ARENA_SEASON_MIN_TEAMS: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const stop = async () => {
    if (proc.kill()) await once(proc, "exit");
  };
  for await (const line of createInterface({ input: proc.stdout })) {
    const url = line.match(/^Arena authority listening on (http:\/\/127\.0\.0\.1:\d+)$/)?.[1];
    if (url) return { url, stop };
  }
  throw Error(`shard ${shard} exited before listening`);
}
