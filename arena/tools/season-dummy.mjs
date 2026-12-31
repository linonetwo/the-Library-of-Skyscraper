#!/usr/bin/env node
// Test fixture only: canned responses and a marker to distinguish launches.
import { createServer } from 'node:http';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const env = process.env;
assert.equal(env.ARENA_PORT, '0');
assert.equal(env.ARENA_BIND_ADDR, '127.0.0.1');
assert.equal(env.ARENA_SEASON_PROFILE, 'test');
assert.equal(env.ARENA_SEASON_CAPACITY, '256');
const marker = join(env.ARENA_DATA_DIR, 'stopped');
const restored = existsSync(marker);
const mode = env.SEASON_FIXTURE;
const season = { id: 's1', opensAt: 100, endsAt: 700, players: 0, capacity: 256,
  tick: 0, tickSeconds: 1, phase: 'opening' };
let joins = 0;
const reads = new Map();
const server = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const reply = x => res.end(JSON.stringify(x));
  if (req.url === '/api/seasons') {
    if (mode === 'redirect') {
      res.writeHead(302, { location: '/forbidden' });
      return reply({ error: 'secret-marker' });
    }
    return reply({ now: 101, nextOpen: 220, seasons: [season] });
  }
  const op = req.url.split('/').at(-1);
  assert.equal(req.url, `/api/seasons/s1/${op}`);
  assert.equal(req.method, op === 'state' ? 'GET' : 'POST');
  if (op === 'join') {
    assert(!restored && !body);
    return reply({ seasonId: 's1', playerId: `p${++joins}`, token: `secret-marker${joins}` });
  }
  const n = Number(/^Bearer secret-marker(\d+)$/.exec(req.headers.authorization)[1]);
  if (restored && mode === 'lost' && n === 2) {
    res.statusCode = 401;
    return reply({ error: req.headers.authorization });
  }
  const record = join(env.ARENA_DATA_DIR, `seat-${n}`);
  if (op === 'plan') writeFileSync(record, body);
  const plan = JSON.parse(readFileSync(record, 'utf8'));
  if (op === 'scripts') {
    const project = JSON.parse(body);
    assert.equal(project.entry, 'main.ts');
    assert.match(project.files['main.ts'], /export function decide/);
    for (const action of ['move', 'gather', 'deliver']) {
      assert.ok(project.files['main.ts'].includes(`type: '${action}'`));
    }
    writeFileSync(record + '.script', 'abc');
  }
  if (op === 'state' && mode !== 'stall' && !(restored && mode === 'frozen')) {
    reads.set(n, (reads.get(n) ?? 0) + 1);
  }
  const round = reads.get(n) ?? 0;
  const active = mode !== 'idle' && mode !== (restored ? 'stoppedAfter' : 'stoppedBefore');
  // The restart itself changes the balance and actor position. Only later
  // samples can prove that the restarted script is doing any work.
  const delivered = restored ? 5 + (active && round > 1 ? 5 : 0) : 0;
  const materials = 12 + delivered + (restored && mode === 'skew' ? 1 : 0);
  return reply({
    season: { ...season, tick: round + (restored ? 200 : 0) },
    player: { id: mode === 'wrong' ? 'other' : `p${n}`, home: 'h', score: 0, materials, plan },
    report: { delivered },
    rooms: [], standings: [], events: [],
    actors: [
      { id: 'a', owner: `p${n}`, hp: 100, roomId: restored ? 'r' : 'h',
        cargo: !restored && active && round > 0 ? 5 : 0 },
      { id: 'b', owner: 'other', hp: 100, roomId: reads.has(n) ? 'r' : 'h', cargo: 0 },
    ],
    script: existsSync(record + '.script') ? { sourceHash: 'abc', publishedAtTick: 0, lastError: null } : null,
  });
});
server.listen(0, '127.0.0.1', () => {
  console.log('secret-marker');
  console.log(`Arena authority listening on http://127.0.0.1:${server.address().port}`);
});
process.on('SIGTERM', () => server.close(() => writeFileSync(marker, 'ok')));
