import assert from 'node:assert/strict';
import { checkPreview } from './season-preview-smoke.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const source = (await readFile(new URL('../season-script.md', import.meta.url), 'utf8'))
  .match(/```ts\n([\s\S]*?)```/)[1];
const client = new Client({ name: 'season-smoke', version: '1.0.0' });
async function call(name, args = {}) {
  const result = await client.callTool({ name: `Season.${name}`, arguments: args });
  const text = result.content[0].text;
  assert(!/"token"\s*:|Bearer /i.test(text), 'Unexpected credential in MCP output');
  assert(!result.isError, text);
  return JSON.parse(text);
}

assert(process.argv[2], 'Pass the local authority executable as the first argument');
const dir = await mkdtemp(join(tmpdir(), 'arena-season-mcp-'));
const authority = spawn(process.argv[2], [], {
  env: { ...process.env, ARENA_BIND_ADDR: '127.0.0.1', ARENA_PORT: '0',
    ARENA_SEASON_PROFILE: 'test', ARENA_SEASON_CAPACITY: '2', ARENA_DATA_DIR: dir },
  stdio: ['ignore', 'pipe', 'inherit'],
});
try {
  let origin;
  const lines = createInterface({ input: authority.stdout, signal: AbortSignal.timeout(10000) });
  for await (const line of lines) {
    origin = line.match(/^Arena authority listening on (http:\/\/127\.0\.0\.1:\d+)$/)?.[1];
    if (origin) break;
  }
  assert(origin, 'No local authority listening address');
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [join(import.meta.dirname, 'server.mjs')],
    env: { ...process.env, ARENA_BASE_URL: origin },
  }));
  const { tools } = await client.listTools();
  for (const name of ['list', 'join', 'state', 'plan', 'publish', 'source', 'versions', 'version', 'rollback', 'timeline', 'report']) {
    assert.equal(tools.find(t => t.name === `Season.${name}`).annotations.readOnlyHint,
      ['list', 'state', 'source', 'versions', 'version', 'timeline', 'report'].includes(name));
  }
  const { seasons } = await call('list');
  const seasonId = seasons.sort((a, b) => b.opensAt - a.opensAt)[0].id;
  const a = await call('join', { seasonId });
  const b = await call('join', { seasonId });
  assert.notEqual(a.handle, b.handle);
  assert.notEqual(a.playerId, b.playerId);
  assert.equal((await client.callTool({ name: 'Session.getState', arguments: { handle: a.handle } })).isError, true);
  await assert.rejects(call('join', { seasonId }), /HTTP 409/);
  const second = await call('plan', { handle: b.handle, preset: 'expand', study: 'logistics' });
  assert.equal(second.player.id, b.playerId);
  assert.equal(second.player.plan.preset, 'expand');
  assert.equal(second.player.plan.study, 'logistics');
  assert.equal(second.economy.tech.logistics, 0);
  const handle = a.handle;
  const files = { 'main.ts': source };
  const presetTrial = await call('preview', { handle: b.handle, files });
  assert.equal(presetTrial.active.preset, 'expand');
  assert.equal(presetTrial.draft.error, null);
  assert(Object.keys(presetTrial.draft.orders).every(id => id.startsWith(`${b.playerId}-`)));
  console.log('Preset trial:', presetTrial.tick, presetTrial.active.preset, presetTrial.draft.sourceHash);
  const published = await call('publish', { handle, files });
  assert(published.script.sourceHash);
  assert.deepEqual(await call('source', { handle }), { files, entry: 'main.ts' });
  assert.equal(await call('source', { handle: b.handle }), null);
  const squadOf = state => state.actors.filter(actor => actor.owner === state.player.id);
  const cargo = state => squadOf(state).reduce((sum, actor) => sum + actor.cargo, 0);
  let previous = published;
  for (let i = 0; i < 20; i++) {
    await delay(published.season.tickSeconds * 1000);
    const state = await call('state', { handle });
    assert.equal(state.player.id, a.playerId);
    assert.equal(state.script.lastError, null);
    assert.equal(state.script.sourceHash, published.script.sourceHash);
    console.log(state.season.tick, squadOf(state).map(({ roomId, cargo }) => ({ roomId, cargo })));
    if (state.season.tick > previous.season.tick && cargo(state) > cargo(previous)) break;
    previous = state;
    assert(i < 19, 'No gathering observed');
  }
  const sourceHash = published.script.sourceHash;
  assert.equal(presetTrial.draft.sourceHash, sourceHash);
  await checkPreview(call, a, b, files, sourceHash);
  const next = await call('publish', { handle, files: { 'main.ts': `${source}\n// revision 2` } });
  assert.notEqual(next.script.sourceHash, sourceHash);
  const history = await call('versions', { handle });
  assert.equal(history.activeSourceHash, next.script.sourceHash);
  assert.deepEqual(history.versions.map(v => v.sourceHash), [next.script.sourceHash, sourceHash]);
  assert.equal(history.versions[0].parentSourceHash, sourceHash);
  for (const name of ['version', 'rollback']) {
    await assert.rejects(call(name, { handle: b.handle, sourceHash }), /HTTP 404/);
  }
  const reset = await call('plan', { handle, preset: 'defend', target: published.player.home });
  assert.equal(reset.script, null);
  assert.equal(await call('source', { handle }), null);
  assert.equal((await call('versions', { handle })).activeSourceHash, null);
  const archived = await call('version', { handle, sourceHash });
  assert.deepEqual(archived.project, { files, entry: 'main.ts' });
  const restored = await call('rollback', { handle, sourceHash });
  assert.equal(restored.script.sourceHash, sourceHash);
  assert(restored.season.tick >= reset.season.tick);
  assert.deepEqual(await call('source', { handle }), archived.project);
  let other = await call('state', { handle: b.handle });
  for (let i = 0; i < 40 && !other.economy.tech.logistics; i++) {
    await delay(other.season.tickSeconds * 1000);
    other = await call('state', { handle: b.handle });
  }
  assert(other.economy.tech.logistics > 0, 'No logistics upgrade observed');
  assert.equal(other.player.plan.preset, 'expand');
  assert.equal(other.player.plan.study, 'logistics');
  const stopped = await call('plan', { handle: b.handle, preset: 'expand', study: null });
  assert.equal(stopped.player.plan.study ?? null, null);
  const latest = await call('timeline', { handle, limit: 1 });
  assert.equal(latest.playerId, a.playerId);
  assert.equal(latest.frames.length, 1);
  assert.equal(latest.nextBeforeTick, latest.frames[0].tick);
  const older = await call('timeline', { handle, beforeTick: latest.nextBeforeTick, limit: 24 });
  assert.equal(older.frames.at(-1).tick, latest.nextBeforeTick - 1);
  assert([...older.frames, ...latest.frames].some(f => f.source.sourceHash === sourceHash));
  const report = await call('report', { handle });
  assert.equal(report.playerId, a.playerId);
  assert.equal(report.season.id, seasonId);
  assert(report.breakdown && report.closedPhases && report.standings);
  console.log('Timeline and report:', latest.tick, older.frames.length, report.season.phase);
  if (process.argv.includes('--archive')) {
    await call('plan', { handle, preset: 'gather' });
    const deadline = Date.now() + 15 * 60_000;
    while ((await call('list')).seasons.some(s => s.id === seasonId)) {
      assert(Date.now() < deadline, 'Season did not rotate out');
      await delay(5000);
    }
    for (const name of ['state', 'timeline']) await assert.rejects(call(name, { handle }), /HTTP 404/);
    for (const seat of [a, b]) {
      const card = await call('report', { handle: seat.handle });
      assert.equal(card.season.id, seasonId);
      assert.equal(card.playerId, seat.playerId);
      assert.equal(card.season.phase, 'settled');
      console.log('Archived report:', card.playerId, card.score, card.closedPhases.length);
    }
  }
  console.log('Season MCP OK:', seasonId, a.playerId, b.playerId, sourceHash, other.economy.tech);
} finally {
  await client.close();
  if (authority.kill()) await once(authority, 'exit');
  await rm(dir, { recursive: true, force: true });
}
