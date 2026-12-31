import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { cold, verify } from '../tools/season-cold.mjs';
import { isDeepStrictEqual } from 'node:util';

const { ARENA_COLD_AUTHORITY, ARENA_SCRIPT_TOOLCHAIN, ARENA_SCRIPT_RUNNER, PATH } = process.env;
const account = `drill:${randomUUID()}`;
const seatKey = randomBytes(32);
const mac = (key, text) => createHmac('sha256', key).update(text).digest('base64url');
const retired = 'test-0';
const ticket = mac(seatKey, `arena-season-seat-v1\n${retired}\n${account}`);
const log = row => console.log(JSON.stringify(row));

async function host(root, dir, run) {
  const edge = randomBytes(32);
  const proc = spawn(ARENA_COLD_AUTHORITY, [], {
    stdio: ['ignore', 'pipe', 'ignore'], cwd: root,
    env: { PATH, TMPDIR: root, ARENA_SCRIPT_TOOLCHAIN, ARENA_SCRIPT_RUNNER,
      ARENA_BIND_ADDR: '127.0.0.1', ARENA_PORT: '0', ARENA_DATA_DIR: dir,
      ARENA_SEASON_PROFILE: 'test', ARENA_SEASON_MIN_TEAMS: '0',
      ARENA_SEASON_EDGE_KEY: edge.toString('base64url'), ARENA_SEASON_SEAT_KEY: seatKey.toString('base64url') },
  });
  const closed = new Promise(resolve => {
    proc.once('error', () => resolve(-1));
    proc.once('exit', code => resolve(code));
  });
  try {
    const lines = createInterface({ input: proc.stdout, signal: AbortSignal.timeout(15000) });
    for await (const line of lines) {
      const url = line.match(/^Arena authority listening on (http:\/\/127\.0\.0\.1:\d+)$/)?.[1];
      if (!url) continue;
      async function api(path, method = 'GET', token, body) {
        const headers = {};
        if (token) headers.authorization = `Bearer ${token}`;
        else if (/\/(join|settlement)$/.test(path)) {
          const time = Math.floor(Date.now() / 1000);
          const op = path.split('/').at(-1);
          headers['X-Arena-Account'] = account;
          headers['X-Arena-Timestamp'] = String(time);
          headers['X-Arena-Signature'] = mac(edge, `arena-season-${op}-v1\n${method}\n${path}\n${time}\n${account}`);
        }
        if (body) headers['Content-Type'] = 'application/json';
        const res = await fetch(url + path, { method, headers, body: JSON.stringify(body),
          redirect: 'error', signal: AbortSignal.timeout(15000) });
        assert.ok(res.ok, `${method} ${path}: HTTP ${res.status}`);
        return path.startsWith('/metrics') ? res.text() : res.json();
      }
      return await run(api);
    }
    throw Error('local startup failed');
  } finally {
    proc.kill('SIGTERM');
    const timer = setTimeout(() => proc.kill('SIGKILL'), 20000);
    const code = await closed;
    clearTimeout(timer);
    assert.equal(code, 0, 'authority did not finish graceful shutdown');
  }
}

// Mirror season_identity/settlement.rs on a disposable checkpoint only.
async function seed(root, dir) {
  const id = await host(root, dir, async api => {
    const { seasons } = await api('/api/seasons');
    const id = seasons[0].id;
    await api(`/api/seasons/${id}/join`, 'POST');
    return id;
  });
  const path = join(dir, 'seasons/test');
  const game = JSON.parse(await readFile(join(path, `${id}.json`)));
  const { world } = game;
  Object.assign(world.season, { id: retired, opensAt: 0, endsAt: 600 });
  world.tick = 600;
  world.tickets = { [createHash('sha256').update(ticket).digest('hex')]: 'p1' };
  world.teams.p1.player.score = world.teams.p1.report.delivered = 15;
  await writeFile(join(path, `${retired}.json`), JSON.stringify(game), { flag: 'wx' });
  return `/api/seasons/${id}`;
}

async function advance(api, live, seat, tick) {
  for (let attempt = 0; attempt < 80; attempt++) {
    const state = await api(`${live}/state`, 'GET', seat.token);
    assert.equal(state.player.id, seat.playerId);
    assert.equal(state.script.lastError, null);
    const metrics = await api('/metrics/seasons');
    const metric = name => Number(metrics.split('\n').find(line =>
      line.startsWith(`arena_season_${name}{season="${seat.seasonId}"} `))?.split(' ').at(-1));
    assert.equal(metric('checkpoint_errors_total'), 0);
    assert.equal(metric('script_errors_total'), 0);
    if (state.season.tick > tick && metric('ready') === 1 && metric('script_calls_total') > 0) return state;
    await delay(250);
  }
  throw Error('no healthy script progress');
}

test('cold migration: retain active owner, running TS, sealed board and claimed evidence',
  { skip: !ARENA_COLD_AUTHORITY }, async t => {
    assert.ok(ARENA_SCRIPT_RUNNER && ARENA_SCRIPT_TOOLCHAIN, 'configure real runner and toolchain');
    const root = await mkdtemp(join(tmpdir(), 'arena-cold-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const [a, backup, b] = ['a', 'backup', 'b'].map(name => join(root, name));
    await mkdir(a);
    await mkdir(b);
    const live = await seed(root, a);
    const claim = `/api/seasons/${retired}/settlement`;
    const report = `/api/seasons/${retired}/report`;
    const project = { entry: 'main.ts', files: { 'main.ts': 'export function decide() { return { intents: [] }; }' } };
    let stopped;
    const before = await host(root, a, async api => {
      const seat = await api(`${live}/join`, 'POST');
      const published = await api(`${live}/scripts`, 'POST', seat.token, project);
      assert.ok(published.script.sourceHash);
      const board = await api(report, 'GET', ticket);
      assert.equal(board.score, 15);
      assert.equal(board.standings[0].score, 15);
      assert.equal((await api(claim)).state, 'pending');
      const receipt = await api(claim, 'POST');
      assert.ok(receipt.state === 'claimed' && receipt.receiptId && receipt.evidenceId && receipt.claimedAt);
      const state = await advance(api, live, seat, published.season.tick);
      log({ phase: 'stop-a', tick: state.season.tick, score: board.score });
      stopped = performance.now();
      return { seat, state, board, receipt };
    });
    const saved = await cold(['backup', a, backup, '--stopped'], log);
    assert.ok(saved.results && saved.receipts === 1);
    const start = performance.now();
    await cold(['restore', backup, b, saved.digest], log);
    await host(root, b, async api => {
      const original = await api(`${live}/state`, 'GET', before.seat.token);
      assert.equal(original.player.id, before.seat.playerId);
      assert.ok(original.season.tick >= before.state.season.tick);
      const seat = await api(`${live}/join`, 'POST');
      assert.ok(seat.token === before.seat.token && seat.playerId === before.seat.playerId);
      const source = await api(`${live}/scripts`, 'GET', before.seat.token);
      assert.deepEqual(source.files, project.files);
      assert.deepEqual(await api(report, 'GET', ticket), before.board);
      for (const method of ['GET', 'POST']) {
        const receipt = await api(claim, method);
        assert.ok(isDeepStrictEqual(receipt, before.receipt), 'receipt changed');
      }
      const state = await advance(api, live, seat, original.season.tick);
      assert.deepEqual(state.script, before.state.script);
      log({ phase: 'verified-b', tick: state.season.tick, restoreToReadyMs: Math.round(performance.now() - start),
        downtimeMs: Math.round(performance.now() - stopped), owner: true, script: true, board: true, receipt: true });
    });
    await verify(a, saved.digest);
    await verify(backup, saved.digest);
    log({ phase: 'preserved', source: true, backup: true });
  });
