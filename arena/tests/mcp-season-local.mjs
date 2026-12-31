import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

export async function localSeason(t, binary, capacity = 2) {
  const dir = await mkdtemp(join(tmpdir(), 'mcp-season-'));
  const { PATH, ARENA_SCRIPT_RUNNER, ARENA_SCRIPT_TOOLCHAIN } = process.env;
  let proc;
  async function stop() {
    if (proc?.kill()) await once(proc, 'exit');
  }
  t.after(async () => {
    await stop();
    await rm(dir, { recursive: true, force: true });
  });
  async function start(port) {
    proc = spawn(binary, [], { stdio: ['ignore', 'pipe', 'inherit'], env: {
      PATH, TMPDIR: dir, ARENA_SCRIPT_RUNNER, ARENA_SCRIPT_TOOLCHAIN,
      ARENA_BIND_ADDR: '127.0.0.1', ARENA_PORT: port, ARENA_DATA_DIR: dir,
      ARENA_SEASON_PROFILE: 'test', ARENA_SEASON_CAPACITY: String(capacity), ARENA_SEASON_MIN_TEAMS: '0',
    } });
    for await (const line of createInterface({ input: proc.stdout, signal: AbortSignal.timeout(10000) })) {
      const url = line.match(/^Arena authority listening on (http:\/\/127\.0\.0\.1:\d+)$/)?.[1];
      if (url) return url;
    }
    throw Error('local authority failed to start');
  }
  const url = await start('0');
  return { url, async restart() {
    await stop();
    if (await start(new URL(url).port) !== url) throw Error('authority changed origin on restart');
  } };
}
