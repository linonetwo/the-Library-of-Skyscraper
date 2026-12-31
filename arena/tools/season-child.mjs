import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export async function launch(binary, directory, signal, profile = 'test') {
  // Never borrow a live deployment's shard, signing keys or bot settings.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('ARENA_SEASON_')));
  const child = spawn(binary, [], {
    stdio: ['ignore', 'pipe', 'ignore'],
    env: {
      ...env,
      ARENA_BIND_ADDR: '127.0.0.1', ARENA_PORT: '0', ARENA_DATA_DIR: directory,
      ARENA_SEASON_PROFILE: profile, ARENA_SEASON_CAPACITY: '256', ARENA_SEASON_MIN_TEAMS: '0',
    },
  });
  const lifetime = new AbortController();
  const exited = new Promise(resolve => {
    child.once('error', () => resolve(null));
    child.once('exit', resolve);
  });
  exited.then(() => lifetime.abort());
  const active = AbortSignal.any([signal, lifetime.signal]);

  async function stop() {
    if (lifetime.signal.aborted) return false;
    child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), 15000);
    try {
      return await exited === 0;
    } finally {
      clearTimeout(timer);
    }
  }

  const lines = createInterface({ input: child.stdout });
  const ready = AbortSignal.any([active, AbortSignal.timeout(15000)]);
  try {
    const port = await new Promise((resolve, reject) => {
      ready.throwIfAborted();
      ready.addEventListener('abort', () => reject(new Error()), { once: true });
      lines.on('line', line => {
        if (!line.startsWith('Arena authority listening on ')) return;
        const match = /^Arena authority listening on http:\/\/127\.0\.0\.1:(\d+)$/.exec(line);
        const value = Number(match?.[1]);
        if (value > 0 && value <= 65535) resolve(value);
        else reject(new Error());
      });
    });
    return { port, signal: active, stop };
  } catch {
    await stop();
    throw new Error('startup');
  } finally {
    lines.close();
    child.stdout.resume();
  }
}
