import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { call, connect } from './mcp-client.mjs';
import { localSeason } from './mcp-season-local.mjs';

// Use a local authority with #358, the matching runner/toolchain and Node 22.18+.
const binary = process.env.ARENA_FACILITY_AUTHORITY;
const roomId = 'pcg:3:0';

function rule(body) {
  return { files: { 'main.ts': `
import type { RuleContext, RuleDecisionResult } from '@skyscraper/arena-script-sdk';
export function decide(ctx: RuleContext): RuleDecisionResult {
  const actor = ctx.squad.actors.find(a => a.role === "gatherer")!;
  const actorId = actor.id, priority = 60, roomId = "${roomId}";
  const site = ctx.world.rooms.find(r => r.id === roomId) as
    {owner: string | null; tower: number} | undefined;
  const move = (roomId: string) => ({intents:[{type:"move" as const, roomId, actorId, priority}]});
  ${body}
}` } };
}

const builder = rule(`
  const home = "pcg:4:0";
  if (site!.tower) return {intents:ctx.squad.actors.map(a =>
    ({type:"move" as const, actorId:a.id, roomId:home, priority}))};
  if (actor.roomId !== roomId) {
    if (actor.cargo) return {intents:[{type:"deliver", actorId, priority}]};
    return move(roomId);
  }
  if (site!.owner !== actor.owner) return {intents:[{type:"claim", actorId, priority, roomId}]};
  if (ctx.player.materials >= 20) return {intents:[{type:"build", kind:"tower", actorId, priority, roomId}]};
  if (actor.cargo >= 10) return move(home);
  return {intents:[{type:"gather", actorId, priority}]};
`);

const besieger = rule(`
  if (!site) return move("pcg:4:-2");
  if (actor.roomId !== roomId) return move(roomId);
  if (!site.tower) return {intents:[]};
  return {intents:[{type:"claim", actorId, priority, roomId}]};
`);

test('MCP: compare both private timelines with facility labels and actual tower HP',
  { skip: !binary, timeout: 120000 }, async t => {
    const { ledger } = await import('../client/src/season/facilities/ledger.ts');
    const { url } = await localSeason(t, binary);
    const { client } = await connect(url);
    t.after(() => client.close());
    const run = (name, args) => call(client, `Season.${name}`, args);
    const seasonId = (await run('list', {})).seasons[0].id;
    async function join() {
      const { handle, playerId } = await run('join', { seasonId });
      const use = (name, args) => run(name, { handle, ...args });
      return { playerId, use };
    }
    const a = await join(), b = await join();
    const idle = rule('return {intents:[]};');
    const site = s => s.rooms.find(r => r.id === roomId);
    async function until(done) {
      for (let i = 0; i < 100; i++) {
        const s = await a.use('state');
        assert.equal(s.script.lastError, null);
        if (done(s)) return s;
        await wait(400);
      }
      assert.fail('facility transition timed out');
    }
    await Promise.all([a.use('publish', builder), b.use('publish', idle)]);
    const built = await until(s => site(s).tower === 100 &&
      !s.actors.some(x => x.owner === a.playerId && x.roomId === roomId));
    const read = async team => (await team.use('timeline', { limit: 24 })).frames
      .flatMap(frame => ledger(frame, team.playerId).rows.map((row, i) =>
        ({ row, raw: frame.facilityReceipts[i], tick: frame.tick })))
      .filter(x => x.row.roomId === roomId);
    const build = (await read(a)).find(x => x.raw.action === 'build');
    assert.equal(build.row.spent, 20);
    assert.equal(build.row.hp, '塔耐久 0 → 100');
    await a.use('publish', idle);
    await b.use('publish', besieger);
    const lost = await until(s => site(s).tower === 0);
    assert.equal(site(lost).owner, a.playerId);
    const defenders = await read(a), attackers = await read(b);
    const hits = list => list.filter(x => x.raw.action === 'siege');
    assert.equal(hits(defenders).length, 4);
    assert.equal(hits(attackers).length, 4);
    for (const [i, d] of hits(defenders).entries()) {
      const other = hits(attackers)[i];
      assert.equal(d.tick, other.tick);
      assert.equal(d.row.actorId, undefined);
      assert.ok(other.row.actorId.startsWith(b.playerId + '-'));
      assert.equal(d.row.hp, `塔耐久 ${100 - i * 25} → ${75 - i * 25}`);
      assert.equal(other.row.hp, d.row.hp);
      console.log(d.tick, d.row.label, d.row.hp, '/', other.row.label);
    }
    assert.equal(hits(defenders).at(-1).row.label, '我方塔被拆，尚未失地');
    await until(s => s.season.tick >= Math.ceil(lost.season.tick / 10) * 10);
    const missed = (await read(a)).find(x => x.tick >= lost.season.tick - 1 && x.raw.reason === 'unguarded');
    assert.equal(missed.row.label, '无塔且无人驻守，本次无收益');
    assert.equal(missed.row.spent, 0);
    console.log(seasonId, roomId, built.season.tick, build.row.label, missed.tick, missed.row.label);
  });
