import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { defaultPcgRecipe, generatePcg, projectIso } from '../shared/pcg.mjs';

test('editor defaults are independent; tower projection uses world metres', () => {
  const first = defaultPcgRecipe();
  first.fixed[0].kind = 'other';
  assert.equal(defaultPcgRecipe().fixed[0].kind, 'library');
  assert.deepEqual(projectIso({ x: 11, y: 12 }), { x: -64, y: 736 });
  assert.equal(projectIso({ x: 0, y: 0, z: 4 }).y, -313.536);
});

const binary = process.env.ARENA_PCG_SERVER;
test('editor fetch against arena authority', { skip: !binary, timeout: 15000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'arena-pcg-'));
  const server = spawn(binary, [], {
    env: { ...process.env, ARENA_PORT: '0', ARENA_BIND_ADDR: '127.0.0.1', ARENA_DATA_DIR: dir },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(async () => {
    if (server.exitCode === null && server.signalCode === null) {
      const closed = once(server, 'close');
      server.kill();
      await closed;
    }
    await rmdir(dir);
  });
  let origin;
  for await (const line of createInterface({ input: server.stdout })) {
    origin = line.match(/Arena authority listening on (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
    if (origin) break;
  }
  assert.ok(origin, 'authority exited before listening');
  const request = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (path, init) => request(new URL(path, origin), init));
  const options = { seed: 42, bounds: { x: -2, y: 0, width: 5, height: 1 } };
  const recipe = defaultPcgRecipe();
  const map = await generatePcg(recipe, options);
  assert.deepEqual(map.rooms.map(r => r.zone), ['explore', 'start', 'fixed', 'start', 'explore']);
  assert.equal(map.links.length, 4);
  await assert.rejects(generatePcg({ ...recipe, kinds: [] }, options), /kinds/);
});
