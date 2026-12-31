import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { call, connect } from './mcp-client.mjs';

const binary = process.env.ARENA_BRIDGE_AUTHORITY;
const roomId = 'pcg:4:-2'; // visible from both starting bases, protected by neither

function project(role, landing) {
  return { entry: 'main.ts', files: { 'main.ts': `
import type { RuleContext, RuleDecisionResult } from "@skyscraper/arena-script-sdk";
type Walker = { hallSurface?: string; hallPosition?: { x: number } };
function ready(a: Walker) {
  return a.hallSurface === "bridge" && a.hallPosition?.x === 18000;
}
export function decide(ctx: RuleContext): RuleDecisionResult {
  const a = ctx.squad.actors.find(x => x.role === "${role}");
  if (!a) return { intents: [] };
  const actorId = a.id, priority = 50, roomId = "${roomId}";
  if (a.roomId !== roomId) return { intents: [{ type: "move", actorId, roomId, priority }] };
  const enemy = ctx.world.actors.find(b => b.roomId === roomId && b.owner !== a.owner && ready(b as Walker));
  if (enemy && ready(a as Walker) && a.hp === 100 && enemy.hp === 100)
    return { intents: [{ type: "attack", actorId, targetId: enemy.id, priority }] };
  return { intents: [{ type: "climb", actorId, edgeId: "hall:${landing}", priority }] };
}` } };
}

async function local(t) {
  const dir = await mkdtemp(join(tmpdir(), 'mcp-bridge-'));
  const { PATH, ARENA_SCRIPT_RUNNER, ARENA_SCRIPT_TOOLCHAIN } = process.env;
  const proc = spawn(binary, [], { stdio: ['ignore', 'pipe', 'inherit'], env: {
    PATH, TMPDIR: dir, ARENA_SCRIPT_RUNNER, ARENA_SCRIPT_TOOLCHAIN,
    ARENA_BIND_ADDR: '127.0.0.1', ARENA_PORT: '0', ARENA_DATA_DIR: dir,
    ARENA_SEASON_PROFILE: 'test', ARENA_SEASON_CAPACITY: '2', ARENA_SEASON_MIN_TEAMS: '0',
  } });
  t.after(async () => {
    if (proc.kill()) await once(proc, 'exit');
    await rm(dir, { recursive: true, force: true });
  });
  for await (const line of createInterface({ input: proc.stdout, signal: AbortSignal.timeout(10000) })) {
    const url = line.match(/^Arena authority listening on (http:\/\/127\.0\.0\.1:\d+)$/)?.[1];
    if (url) return url;
  }
  throw Error('bridge authority failed to start');
}

test('MCP: two published TS teams meet across an atrium and exchange fire on its bridge',
  { skip: !binary, timeout: 150000 }, async t => {
    const { client } = await connect(await local(t));
    t.after(() => client.close());
    const season = (name, args) => call(client, `Season.${name}`, args);
    const seasonId = (await season('list', {})).seasons[0].id;
    async function team(role, landing) {
      const { handle, playerId } = await season('join', { seasonId });
      const run = (name, args) => season(name, { handle, ...args });
      const publish = goal => run('publish', project(role, goal));
      const state = await publish(landing);
      const id = state.actors.find(a => a.owner === playerId && a.role === role).id;
      return { id, run, publish, hash: state.script.sourceHash };
    }
    const a = await team('guard', 'bridge');
    const b = await team('scout', 'ground');
    const both = fn => Promise.all([a, b].map(fn));
    async function observe(label, done) {
      let contact = false;
      for (let i = 0; i < 100; i++) {
        const views = await both(async ({ run, id }) => {
          const [state, hall] = await Promise.all([run('state'), run('hall', { roomId })]);
          assert.ok(!state.script.lastError, `${id}: ${state.script.lastError}`);
          return { state, hall, self: hall.actors.find(x => x.id === id) };
        });
        const tick = views[0].hall.tick;
        const synced = views.every(v => v.self && v.hall.tick === tick && v.state.season.tick === tick);
        if (synced && label === 'hit' && !contact && views.every(({ hall }, i) =>
          hall.actors.some(x => x.id === [b, a][i].id))) {
          const { surface, x, y, z } = views[1].self;
          console.log(`tick ${tick}: first sampled mutual contact during ascent, scout ${surface} (${x},${y},${z})`);
          contact = true;
        }
        if (synced && done(...views.map(v => v.self))) {
          console.log(seasonId, roomId, label, tick, views.map(({ self: x }) => `${x.id} ${x.surface} z=${x.z} hp=${x.hp}`));
          return views;
        }
        await wait(500);
      }
      assert.fail(`timeout: ${label}`);
    }
    const low = await observe('split', (x, y) => x.surface === 'bridge' && x.x === 18000 && y.z === 0);
    for (const view of [low[1].state, low[1].hall]) assert.ok(!view.actors.some(x => x.id === a.id));
    // Replay the same guessed ID as a private draft, never as the live rule.
    const probe = () => b.run('preview', { files: { 'main.ts': `export function decide() {
      return { intents: [{ type: "attack" as const, actorId: ${JSON.stringify(b.id)},
        targetId: ${JSON.stringify(a.id)}, priority: 50 }] };
    }` } });
    const hidden = await probe();
    assert.equal(hidden.active.error, null);
    assert.match(hidden.draft.error, /invisible target/);
    console.log(`tick ${hidden.tick}: floor → bridge absent from state/hall, draft lock rejected`);
    b.hash = (await b.publish('bridge')).script.sourceHash;
    const high = await observe('hit', (x, y) => x.hp < 100 && y.hp < 100);
    const visible = await probe();
    assert.equal(visible.draft.sourceHash, hidden.draft.sourceHash);
    assert.equal(visible.draft.error, null);
    assert.deepEqual(visible.draft.orders[b.id], { type: 'attack', target: a.id });
    console.log(`tick ${visible.tick}: same draft now locks ${a.id}`);
    for (const { state, hall } of high) {
      for (const { id } of [a, b]) {
        assert.ok(state.actors.some(x => x.id === id));
        assert.ok(hall.actors.some(x => x.id === id && x.surface === 'bridge' && x.z === 5000));
      }
    }
    const ticks = await both(async ({ run, id, hash }, i) => {
      const { frames } = await run('timeline', { limit: 12 });
      const frame = frames.find(f => f.actors.some(x => x.actorId === id && x.intent?.type === 'attack'));
      assert.ok(frame, `missing ${id} attack`);
      assert.equal(frame.source.sourceHash, hash);
      assert.equal(frame.failure, null);
      const actor = frame.actors.find(x => x.actorId === id);
      assert.equal(actor.intent.targetId, [b, a][i].id);
      assert.equal(actor.blockedReason, null);
      assert.equal(actor.before.hp, 100);
      assert.equal(actor.hpAfterCombat, [85, 75][i]);
      assert.equal(actor.hpAfterCombat, high[i].self.hp);
      console.log(`tick ${frame.tick} ${hash.slice(0, 10)} ${id} → ${actor.intent.targetId}; own HP 100 → ${actor.hpAfterCombat}`);
      return frame.tick;
    });
    assert.equal(ticks[0], ticks[1]);
  });
