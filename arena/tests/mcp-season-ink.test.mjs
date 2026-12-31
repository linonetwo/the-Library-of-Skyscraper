import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { call, connect } from './mcp-client.mjs';
import { localSeason } from './mcp-season-local.mjs';

const binary = process.env.ARENA_INK_AUTHORITY;
const roomId = 'pcg:4:-2';
const project = source => ({ entry: 'main.ts', files: { 'main.ts': source } });
const approach = project(`
import type { RuleContext, RuleDecisionResult } from '@skyscraper/arena-script-sdk';
export function decide(ctx: RuleContext): RuleDecisionResult {
  const a = ctx.squad.actors.find(x => x.role === 'guard')!;
  const actorId = a.id, priority = 1;
  if (a.roomId !== '${roomId}') {
    const distance = (r: {q:number,r:number}) =>
      Math.max(Math.abs(r.q-4), Math.abs(r.r+2), Math.abs(r.q+r.r-2));
    const goal = [...ctx.world.rooms].sort((a,b) => distance(a)-distance(b))[0];
    return { intents: [{ type:'move', actorId, priority, roomId:goal.id }] };
  }
  return { intents: [{ type:'climb', actorId, priority, edgeId:'hall:bridge' }] };
}`);

function spell(target, valid) {
  return project(`
import type { RuleContext, RuleDecisionResult, ChantInkStrike } from '@skyscraper/arena-script-sdk';
export const chantInkStrike: ChantInkStrike = (input, api) => {
  const obs = api.observe();
  ${valid ? 'if (obs.enemyId === input.targetId) api.seal(api.channel(obs));' : ''}
};
export function decide(ctx: RuleContext): RuleDecisionResult {
  const guard = ctx.squad.actors.find(x => x.role === 'guard')!;
  const enemy = ctx.world.enemies?.find(x => x.id === '${target}');
  if (!enemy || ctx.tick + 1 < ctx.player.ink!.castReadyTick) return { intents: [] };
  return { intents: [{type:'cast', skillId:'ink-strike', actorId:guard.id, targetId:enemy.id, priority:3}] };
}`);
}

async function until(label, read, seconds = 15) {
  const end = Date.now() + seconds * 1000;
  do {
    const result = await read();
    if (result) return result;
    await wait(150);
  } while (Date.now() < end);
  assert.fail(`timeout: ${label}`);
}

test('MCP: hosted ink survives restart, retains authorship and can be interrupted',
  { skip: !binary, timeout: 150000 }, async t => {
    const authority = await localSeason(t, binary, 3);
    const { client } = await connect(authority.url);
    t.after(() => client.close());
    const season = (name, args) => call(client, `Season.${name}`, args);
    const seasonId = (await season('list', {})).seasons[0].id;
    async function join() {
      const { handle, playerId } = await season('join', { seasonId });
      const run = (name, args) => season(name, { handle, ...args });
      const posted = await run('publish', approach);
      const id = posted.actors.find(x => x.owner === playerId && x.role === 'guard').id;
      return { id, run, state: () => run('state'), hall: () => run('hall', { roomId }) };
    }
    const a = await join(), b = await join(), witness = await join();
    const all = [a, b, witness];
    await until('three guards on bridge', async () => {
      const states = await Promise.all(all.map(x => x.state()));
      return states.every((s, i) => {
        assert.ok(!s.script.lastError, s.script.lastError);
        const guard = s.actors.find(x => x.id === all[i].id);
        return guard.roomId === roomId && guard.hallStep && guard.state === 'idle';
      });
    }, 60);
    const initial = await witness.hall();
    assert(all.every(x => initial.actors.some(y => y.id === x.id && y.surface === 'bridge')));
    const good = spell(b.id, true), bad = spell(b.id, false);
    const before = await a.run('versions');
    const { draft } = await a.run('preview', good);
    assert.equal(draft.error, null);
    const hash = draft.sourceHash;
    assert.deepEqual(draft.orders[a.id], { type: 'cast', target: b.id });
    assert.equal(draft.chants[0].skillSourceHash, hash);
    assert.deepEqual(draft.chants[0].steps.map(x => x.op), ['observe', 'channel', 'seal']);
    const invalid = (await a.run('preview', bad)).draft;
    assert.equal(invalid.chants[0].reason, 'chant-mismatch');
    assert.deepEqual(await a.run('versions'), before);
    assert.equal((await a.state()).ink.energy, 3);
    console.log(seasonId, roomId, 'preview', hash.slice(0, 10), invalid.chants[0].reason);

    async function cues(phase, start) {
      return until(phase, async () => {
        const [own, peer, third] = await Promise.all(all.map(x => x.hall()));
        if (own.tick !== peer.tick || own.tick !== third.tick) return;
        const cue = own.casts.find(c => c.phase === phase && c.tick >= start);
        if (!cue) return;
        assert.deepEqual(peer.casts, own.casts);
        assert.deepEqual(third.casts, []);
        assert.deepEqual(third.events, []);
        assert(all.every(x => third.actors.some(y => y.id === x.id)));
        assert.equal(cue.source, a.id);
        assert.equal(cue.target, b.id);
        assert.doesNotMatch(JSON.stringify([own, peer, third]), /skillSourceHash|intentIndex|steps|Bearer|token/);
        assert(!JSON.stringify(peer).includes(hash));
        return { cue, own };
      });
    }
    async function receipt(phase, start, skillHash, damage, reason) {
      const { cue, own } = await cues(phase, start);
      const state = await a.state();
      const last = state.ink.last;
      assert.equal(last.tick, cue.tick);
      assert.equal(last.startedTick, start);
      assert.equal(last.phase, phase);
      assert.equal(last.skillSourceHash, skillHash);
      assert.equal(last.reason, reason);
      assert.equal(last.damage, damage);
      assert.equal(cue.damage, damage);
      assert.deepEqual(cue.impact, last.impact);
      assert.equal(Boolean(cue.impact), damage > 0);
      const page = await a.run('timeline', { limit: 1, beforeTick: cue.tick });
      const frame = page.frames[0];
      assert.equal(frame.tick, cue.tick - 1);
      assert.deepEqual(frame.spell, last);
      assert.equal(frame.actors.find(x => x.actorId === a.id).blockedReason, reason);
      for (const seat of [b, witness]) {
        const other = await seat.state();
        assert.equal(other.ink.last, null);
        const history = await seat.run('timeline', { limit: 8 });
        assert(!history.frames.some(f => f.spell));
        assert(!JSON.stringify([other, history]).includes(skillHash));
      }
      console.log(`${start} → ${cue.tick}: ${phase}, ${reason ?? 'hit'}, damage=${damage}, source=${skillHash.slice(0, 10)}`);
      return { own, frame, cue };
    }

    const posted = await a.run('publish', good);
    assert.equal(posted.script.sourceHash, hash);
    const first = await cues('started', posted.season.tick);
    assert.equal(first.cue.releaseTick, first.cue.tick + 2);
    const hold = await a.run('rollback', { sourceHash: before.activeSourceHash });
    assert.equal(hold.ink.releaseTick, first.cue.releaseTick);
    assert.equal(hold.ink.energy, 2);
    await authority.restart();
    const released = await receipt('released', first.cue.tick, hash, 16, null);
    assert.equal(released.cue.castId, first.cue.castId);
    assert.equal(released.cue.tick, first.cue.releaseTick);
    assert.equal(released.frame.source.sourceHash, before.activeSourceHash);
    const hp = (hall, seat) => hall.actors.find(x => x.id === seat.id).hp;
    assert.equal(hp(released.own, b), 84);
    assert.equal((await a.run('versions')).activeSourceHash, before.activeSourceHash);
    assert.deepEqual((await a.run('version', { sourceHash: hash })).project, good);
    await assert.rejects(b.run('version', { sourceHash: hash }), /HTTP 404/);
    await assert.rejects(witness.run('rollback', { sourceHash: hash }), /HTTP 404/);

    const incomplete = await a.run('publish', bad);
    assert.equal(incomplete.script.sourceHash, invalid.sourceHash);
    const second = await cues('started', incomplete.season.tick);
    const refused = await receipt('rejected', second.cue.tick, invalid.sourceHash, 0, 'chantMismatch');
    assert.equal(hp(refused.own, b), 84);

    const counter = project(`
import type { RuleContext, RuleDecisionResult } from '@skyscraper/arena-script-sdk';
export function decide(ctx: RuleContext): RuleDecisionResult {
  const guard = ctx.squad.actors.find(x => x.role === 'guard')!;
  const enemy = ctx.world.actors.find(x => x.id === '${a.id}' && x.state === 'casting');
  if (!enemy) return { intents: [] };
  return { intents: [{type:'attack', actorId:guard.id, targetId:enemy.id, priority:5}] };
}`);
    await b.run('publish', counter);
    const resumed = await a.run('rollback', { sourceHash: hash });
    assert.equal(resumed.script.sourceHash, hash);
    const third = await cues('started', resumed.season.tick);
    const stopped = await receipt('interrupted', third.cue.tick, hash, 0, 'heavyHit');
    assert(stopped.cue.tick < third.cue.releaseTick);
    assert.equal(hp(stopped.own, a), 75);
    assert.equal(hp(stopped.own, b), 84);
    assert(stopped.own.events.some(e => e.tick === stopped.cue.tick && e.source === b.id &&
      e.target === a.id && e.kind === 'melee' && e.damage === 25));
    const after = await until('past cancelled release', async () => {
      const state = await a.state();
      return state.season.tick >= third.cue.releaseTick && state;
    });
    assert.equal(after.ink.releaseTick, null);
    assert.equal(after.ink.last.phase, 'interrupted');
    assert.equal(hp(after, b), 84);
  });
