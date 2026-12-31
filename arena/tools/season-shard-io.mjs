import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

export class Check extends Error {}

export function check(value, code) {
  if (!value) throw new Check(code);
}

export async function digest(path) {
  const hash = createHash('sha256');
  for await (const data of createReadStream(path)) hash.update(data);
  return hash.digest('hex');
}

// Keep credentials out of logs even on failure. Never inherit live service settings.
export async function launch(binary, shard, data, signal, port = '0') {
  const { PATH, ARENA_SCRIPT_TOOLCHAIN, ARENA_SCRIPT_RUNNER } = process.env;
  const proc = spawn(binary, [], {
    stdio: ['ignore', 'pipe', 'ignore'],
    env: { PATH, ARENA_SCRIPT_TOOLCHAIN, ARENA_SCRIPT_RUNNER, TMPDIR: data,
      ARENA_BIND_ADDR: '127.0.0.1', ARENA_PORT: port, ARENA_DATA_DIR: data,
      ARENA_SEASON_PROFILE: 'test', ARENA_SEASON_CAPACITY: '256',
      ARENA_SEASON_SHARD: shard, ARENA_SEASON_MIN_TEAMS: '0' },
  });
  const exited = new Promise(resolve => {
    proc.once('exit', resolve);
    proc.once('error', () => resolve(null));
  });
  async function stop() {
    if (!proc.kill('SIGTERM')) return false;
    const timer = setTimeout(() => proc.kill('SIGKILL'), 20000);
    try { return await exited === 0; }
    finally { clearTimeout(timer); }
  }
  const lines = createInterface({ input: proc.stdout });
  const ready = AbortSignal.any([signal, AbortSignal.timeout(30000)]);
  try {
    const url = await new Promise((resolve, reject) => {
      const failed = () => reject(new Check(`startup:${shard}`));
      exited.then(failed);
      ready.throwIfAborted();
      ready.addEventListener('abort', failed, { once: true });
      lines.on('line', line => {
        const m = /^Arena authority listening on (http:\/\/127\.0\.0\.1:(\d+))$/.exec(line);
        if (m && +m[2] > 0 && +m[2] <= 65535 && (port === '0' || m[2] === port)) resolve(m[1]);
      });
    });
    return { url, stop };
  } catch (error) {
    await stop();
    throw error;
  } finally {
    lines.close();
    proc.stdout.resume();
  }
}

export function latency(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const p = q => sorted.length ? +sorted[Math.ceil(q * sorted.length) - 1].toFixed(2) : null;
  return { n: sorted.length, p50: p(.5), p95: p(.95), p99: p(.99), max: p(1) };
}

export function client(port, signal) {
  const metrics = new Map();
  async function request(stage, shard, op, path, { token, data, expect = 200 } = {}) {
    const key = `${stage}/${shard}/${op}`;
    if (!metrics.has(key)) metrics.set(key, { times: [], failures: {}, expect });
    const { times, failures } = metrics.get(key);
    const started = performance.now();
    let reason = 'transport';
    try {
      const headers = { 'content-type': 'application/json' };
      if (token) headers.authorization = `Bearer ${token}`;
      const response = await fetch(`http://127.0.0.1:${port}${path}`, {
        headers, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
        method: data === undefined ? 'GET' : 'POST', body: JSON.stringify(data),
      });
      const text = await response.text();
      reason = `http${response.status}`;
      check(response.status === expect, reason);
      reason = 'json';
      const value = JSON.parse(text);
      times.push(performance.now() - started);
      return value;
    } catch (error) {
      if (error.name === 'TimeoutError') reason = 'timeout';
      failures[reason] = (failures[reason] ?? 0) + 1;
      throw new Check(`${key}:${reason}`);
    }
  }
  function summary() {
    return Object.fromEntries([...metrics].map(([key, { times, failures, expect }]) =>
      [key, { ...latency(times), expect, failures }]));
  }
  return { request, summary };
}
