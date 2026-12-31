import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { call, connect } from './mcp-client.mjs';
import { localSeason } from './mcp-season-local.mjs';

// Opt in with absolute ARENA_PAGES_AUTHORITY, ARENA_SCRIPT_RUNNER and
// ARENA_SCRIPT_TOOLCHAIN paths. Both authority and SDK must support season pages.
// node --test arena/tests/mcp-season-pages.test.mjs
const binary = process.env.ARENA_PAGES_AUTHORITY;
const wrong = '  错页 / β  ①  ';
const recipeAt = tick => ({ cargo: 1, compute: 1, supplies: tick % 120 < 60 ? 2 : 1 });

function rule({ id, q, r }, mode) {
  return { files: { 'main.ts': `
import type { RuleContext, RuleDecisionResult, ActionIntentDraft, ShelfIntentDraft } from '@skyscraper/arena-script-sdk';
export function decide(ctx: RuleContext): RuleDecisionResult<ActionIntentDraft | ShelfIntentDraft> {
  const a = ctx.squad.actors.find(a => a.role === 'gatherer')!;
  const actorId = a.id, priority = 60, shelfId = '${id}';
  const move = (roomId: string) => ({ intents: [{ type: 'move' as const, actorId, priority, roomId }] });
  if (!a.cargo) {
    const home = (ctx.player as { home?: string }).home;
    const base = ctx.world.rooms.find(r => r.id === home)!;
    const stock = ctx.world.rooms.find(r => r.q === base.q - 1 && r.r === base.r)!;
    return stock.id === a.roomId ? { intents: [{ type: 'gather', actorId, priority }] } : move(stock.id);
  }
  if (a.roomId !== shelfId) {
    const distance = (p: {q:number;r:number}) => {
      const x = p.q - (${q}), y = p.r - (${r});
      return Math.max(Math.abs(x), Math.abs(y), Math.abs(x + y));
    };
    return move([...ctx.world.rooms].sort((a,b) => distance(a)-distance(b))[0].id);
  }
  const pages = ctx.world.pages!;
  const page = pages.shelves.find(s => s.roomId === shelfId)?.candidate;
  const mode: string = '${mode}';
  if (mode === 'ground') return { intents: [] };
  if (!page) return { intents: [{ type: 'scanShelf', actorId, priority, shelfId }],
    taskPatches: [{ type: 'upsert', task: { id:'access', actorId, kind:'climb', roomId:shelfId,
      status:'running', priority, blockedReason:null } }] };
  // Do not spend the only experiment load just before rollover.
  if (mode === 'identify' && page.expiresAtTick - ctx.tick < 48) return { intents: [] };
  if (mode === 'bad') return { intents: [], invokePage: { actorId, shelfId, key: ${JSON.stringify(wrong)} } };
  if (mode !== 'blind' && !page.recipe)
    return { intents: [{ type: 'identifyShelf', actorId, priority, shelfId }] };
  if (mode === 'identify') return { intents: [] };
  if (pages.receipts.some(r => r.action === 'invokePage' && r.supplies)) return { intents: [] };
  return { intents: [], invokePage: { actorId, shelfId, key: page.key } };
}` } };
}

test('MCP: shared upper archive, independent notebooks and exact production costs',
  { skip: !binary, timeout: 180000 }, async t => {
    const { url } = await localSeason(t, binary);
    const { client } = await connect(url);
    t.after(() => client.close());
    const season = (name, args) => call(client, `Season.${name}`, args);
    const seasonId = (await season('list', {})).seasons[0].id;
    async function join() {
      const { handle, playerId } = await season('join', { seasonId });
      const run = (name, args) => season(name, { handle, ...args });
      const state = await run('state');
      const id = state.actors.find(x => x.owner === playerId && x.role === 'gatherer').id;
      return { run, id, state };
    }
    const a = await join(), b = await join();
    async function archive() {
      for (const team of [a, b]) {
        for (const room of team.state.rooms.filter(r => r.kind === 'shelf')) {
          const hall = await team.run('hall', { roomId: room.id });
          if (hall.furniture.some(f => f.kind === 'Archive' && f.cover === 'hall:west')) return room;
        }
      }
      assert.fail('no visible Archive');
    }
    const room = await archive();
    const publish = (team, mode) => team.run('publish', rule(room, mode));
    const page = s => s.pages.shelves.find(x => x.roomId === room.id)?.candidate;
    const actor = (s, team) => s.actors.find(x => x.id === team.id);
    async function until(team, done) {
      for (let i = 0; i < 180; i++) {
        const s = await team.run('state');
        assert.equal(s.script.lastError, null);
        if (done(s)) return s;
        await wait(500);
      }
      assert.fail('no progress');
    }
    await Promise.all([publish(a, 'identify'), publish(b, 'ground')]);
    const first = await until(a, s => page(s)?.recipe);
    const peer = await until(b, s => page(s) === null);
    const before = page(first);
    assert.equal(actor(first, a).hp, 100);
    assert.equal(actor(first, a).cargo, 2);
    assert.equal(actor(peer, b).cargo, 5);
    assert.equal(first.tasks.items.find(x => x.id === 'access')?.actorId, a.id);
    assert.deepEqual(peer.pages.receipts, []);
    assert.ok(!JSON.stringify(peer).includes(before.key));
    const hall = team => team.run('hall', { roomId: room.id });
    const [high, low] = await Promise.all([hall(a), hall(b)]);
    assert.equal(actor(high, a).z, 5000);
    assert.equal(actor(low, b).z, 0);
    assert.ok(!actor(low, a));
    assert.ok(!actor(high, b));
    const { frames } = await a.run('timeline', { limit: 24 });
    const identify = first.pages.receipts[0];
    assert.equal(identify.action, 'identifyShelf');
    assert.equal(identify.submittedKey, null);
    assert.equal(identify.key, before.key);
    assert.deepEqual(identify.recipe, recipeAt(identify.tick));
    assert.deepEqual(identify.spent, { cargo: 3, compute: 0 });
    const scan = frames.flatMap(f => f.pageReceipts ?? []).find(r => r.action === 'scanShelf' && r.key === before.key);
    assert.ok(scan);
    assert.equal(scan.submittedKey, null);
    assert.equal(scan.recipe, null);
    assert.deepEqual(frames.find(f => f.tick === identify.tick).pageReceipts, [identify]);
    console.log(seasonId, room.id, identify.tick, 'identified', before.key, 'expires', before.expiresAtTick);
    await publish(b, 'blind');
    const second = await until(b, s => s.pages.receipts[0]?.blockedReason === 'identifyRequired');
    assert.equal(page(second).key, before.key);
    assert.equal(page(second).expiresAtTick, before.expiresAtTick);
    assert.equal(page(second).recipe, null);
    assert.equal(actor(second, b).cargo, 5);
    assert.equal(actor(second, b).hp, 100);
    for (const h of await Promise.all([hall(a), hall(b)])) {
      assert.ok(actor(h, a) && actor(h, b));
      assert.ok(!JSON.stringify(h).includes(before.key));
    }
    await publish(a, 'bad');
    const bad = await until(a, s => s.pages.receipts[0]?.blockedReason === 'pageChanged');
    assert.equal(actor(bad, a).cargo, 2);
    for (const [team, s] of [[b, second], [a, bad]]) {
      const r = s.pages.receipts[0];
      assert.equal(r.key, before.key);
      assert.equal(r.submittedKey, team === b ? before.key : wrong);
      assert.deepEqual(r.recipe, team === b ? null : recipeAt(r.tick));
      const history = await team.run('timeline', { limit: 24 });
      assert.deepEqual(history.frames.find(f => f.tick === r.tick).pageReceipts, [r]);
      assert.deepEqual(r.spent, { cargo: 0, compute: 0 });
      assert.equal(r.supplies, 0);
      console.log(r.tick, r.blockedReason, 'no charge');
    }
    await publish(a, 'produce');
    const made = await until(a, s => s.pages.receipts[0]?.supplies);
    const r = made.pages.receipts[0];
    assert.equal(r.action, 'invokePage');
    assert.equal(r.blockedReason, null);
    assert.equal(r.key, before.key);
    assert.equal(r.submittedKey, before.key);
    assert.deepEqual(r.recipe, recipeAt(r.tick));
    assert.deepEqual(r.spent, { cargo: 1, compute: 1 });
    assert.equal(r.supplies, r.recipe.supplies);
    assert.equal(made.economy.supplies, bad.economy.supplies + r.supplies);
    assert.equal(actor(made, a).cargo, 1);
    assert.equal(actor(made, a).hp, 100);
    const log = await a.run('timeline', { limit: 12 });
    assert.deepEqual(log.frames.find(f => f.tick === r.tick).pageReceipts, [r]);
    console.log(r.tick, 'cargo 5 → 2 → 1, supplies +' + r.supplies);
  });
