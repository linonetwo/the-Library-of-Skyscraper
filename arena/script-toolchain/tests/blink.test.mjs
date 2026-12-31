import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { compileRule } from '../src/compile.mjs';

const main = `import type { RuleContext, BlinkRuleDecisionResult } from '@skyscraper/arena-script-sdk';
export function decide(ctx: RuleContext): BlinkRuleDecisionResult {
  const b = ctx.world.blink;
  if (!b?.known || ctx.tick + 1 < b.readyTick || !b.landings.length) return { intents: [] };
  return { intents: [
    { type: 'gather', actorId: 'gatherer', priority: 1 },
    { type: 'cast', actorId: b.actorId, skillId: 'blink', targetId: b.landings[0].id, priority: 2 },
    { type: 'cast', actorId: 'other', skillId: 'ink-strike', targetId: 'enemy', priority: 1 },
  ] };
}`;
const custom = `import type { ChantInput, BlinkChantApi } from '@skyscraper/arena-script-sdk';
export function chantBlink(input: ChantInput, api: BlinkChantApi) {
  const point = api.observe();
  if (point.id === input.targetId && point.z === 1200) api.decorator(api.pipeline(point));
}`;
const project = skill => skill ? {
  'main.ts': `${main}\nexport { chantBlink } from './skills/blink';`,
  'skills/blink.ts': skill,
} : { 'main.ts': main };

test('default cast narrowing preserves legacy ink tables; blink requires opt-in', async () => {
  const { diagnostics } = await compileRule({ files: { 'main.ts': `
import type { ActionIntentDraft, CastIntentDraft, BlinkIntentDraft, RuleDecisionResult, BlinkRuleDecisionResult } from '@skyscraper/arena-script-sdk';
const costs: Record<CastIntentDraft['skillId'], number> = { 'ink-strike': 1 };
function cost(i: ActionIntentDraft) { return i.type === 'cast' ? costs[i.skillId] : 0; }
function total(d: RuleDecisionResult) { return d.intents.map(cost); }
export function decide(): BlinkRuleDecisionResult {
  const ink: CastIntentDraft = { type: 'cast', skillId: 'ink-strike', actorId: 'a', targetId: 'enemy', priority: costs['ink-strike'] };
  const blink: BlinkIntentDraft = { type: 'cast', skillId: 'blink', actorId: 'b', targetId: 'hall-step:21', priority: 1 };
  // @ts-expect-error New skills must not widen the default decision.
  const legacy: RuleDecisionResult = { intents: [blink] };
  return { intents: [ink, blink] };
}` } });
  assert.deepEqual(diagnostics, []);
});

test('blink authoring uses landing ids and distinct, opaque products', async () => {
  const result = await compileRule({ files: project(custom) });
  assert.deepEqual(result.diagnostics, []);
  assert.ok(JSON.parse(result.bundle.sourceMap).sources.some(path => path.endsWith('/skills/blink.ts')));
  const invalid = await compileRule({ files: project(custom.replace('api.pipeline(point)', 'point')) });
  assert.equal(invalid.bundle, undefined);
  assert.deepEqual(invalid.diagnostics.map(d => [d.file, d.code]), [['skills/blink.ts', 2345]]);
  const coords = await compileRule({ files: { 'main.ts': main.replace('b.landings[0].id', 'b.landings[0]') } });
  assert.equal(coords.bundle, undefined);
  assert.deepEqual(coords.diagnostics.map(d => [d.file, d.code]), [['main.ts', 2322]]);
});

test('V8 selects official or published blink independently of ink in the same decision',
  { skip: !process.env.ARENA_SCRIPT_RUNNER }, async () => {
    const context = { tick: 17, world: { blink: {
      actorId: 'guard', known: true, readyTick: 18,
      landings: [{ id: 'hall-step:21', x: 300, y: 400, z: 1200 }],
    } } };
    const officialHash = async id => createHash('sha256')
      .update(await readFile(new URL(`../../script-sdk/skills/${id}.js`, import.meta.url))).digest('hex');
    const steps = [{ op: 'observe' }, { op: 'pipeline', from: 0 }, { op: 'decorator', from: 1 }];
    for (const skill of [null, custom, custom.replace('api.decorator(api.pipeline(point))', 'api.pipeline(point)')]) {
      const { bundle, diagnostics } = await compileRule({ files: project(skill) });
      assert.deepEqual(diagnostics, []);
      const run = spawnSync(process.env.ARENA_SCRIPT_RUNNER, [], {
        input: JSON.stringify({ bundle, context }) + '\n', encoding: 'utf8',
      });
      assert.equal(run.status, 0, run.stderr);
      const { failure, decision, chants } = JSON.parse(run.stdout);
      assert.equal(failure, undefined);
      assert.equal(decision.intents[1].targetId, 'hall-step:21');
      assert.equal(decision.chants, undefined);
      const incomplete = skill && skill !== custom;
      assert.deepEqual(chants, [{
        intentIndex: 1, actorId: 'guard', targetId: 'hall-step:21', observedTick: 17,
        skillSourceHash: skill ? bundle.sourceHash : await officialHash('blink'),
        steps: incomplete ? steps.slice(0, 2) : steps,
        ...(incomplete && { reasonCode: 'chant-mismatch' }),
      }, {
        intentIndex: 2, actorId: 'other', targetId: 'enemy', observedTick: 17,
        skillSourceHash: await officialHash('ink-strike'),
        steps: [{ op: 'observe' }, { op: 'channel', from: 0 }, { op: 'seal', from: 1 }],
      }]);
    }
  });
