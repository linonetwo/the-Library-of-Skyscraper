import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compileRule } from '../src/compile.mjs';
import { runCases, source } from './fixtures/folio-bolt.mjs';

test('folio-bolt opts in without changing previous module returns or sharing handles', async () => {
  const { diagnostics } = await compileRule({ files: { 'main.ts': `${source}
import type { ActionRuleModule, SlowNetRuleDecisionResult, SlowNetChantApi, BlinkChantApi } from '@skyscraper/arena-script-sdk';
const bolt: ActionRuleModule<FolioBoltRuleDecisionResult> = { decide, chantFolioBolt };
function legacy(mod: ActionRuleModule, ctx: RuleContext): SlowNetRuleDecisionResult {
  const costs = { 'ink-strike': 1, blink: 1, 'slow-net': 2 };
  const result = mod.decide(ctx);
  for (const i of result.intents) if (i.type === 'cast') costs[i.skillId];
  return result;
}
function brands(api: FolioBoltChantApi, net: SlowNetChantApi, blink: BlinkChantApi) {
  // @ts-expect-error A landing is not a PvE observation.
  api.pipeline(blink.observe());
  // @ts-expect-error A net route cannot finish a bolt.
  api.decorator(net.pipeline(net.observe()));
}` } });
  assert.deepEqual(diagnostics, []);
});

test('CLI → V8 binds the authorized PvE instance, source and original index',
  { skip: !process.env.ARENA_SCRIPT_RUNNER }, () => {
    const official = createHash('sha256').update(readFileSync(
      new URL('../../script-sdk/skills/folio-bolt.js', import.meta.url))).digest('hex');
    const steps = [{ op: 'observe' }, { op: 'pipeline', from: 0 }, { op: 'decorator', from: 1 }];
    for (const { name, request, response } of runCases(process.env.ARENA_SCRIPT_RUNNER)) {
      assert.equal(response.failure, undefined, name);
      const mixed = name === 'mixed';
      const index = mixed ? 2 : 0;
      const targetId = name === 'forged' ? 'pve:5:0:99' : 'pve:5:0:36';
      assert.deepEqual(response.decision.intents[index], {
        type: 'cast', skillId: 'folio-bolt', actorId: 'p1-guard', targetId, priority: 5,
      });
      assert.equal(response.chants.length, mixed ? 2 : 1);
      if (mixed) {
        assert.equal(response.chants[0].intentIndex, 1);
        assert.deepEqual(response.chants[0].steps, steps);
        assert.equal(response.chants[0].reasonCode, undefined);
      }
      const { steps: actual, reasonCode, ...binding } = response.chants.at(-1);
      assert.deepEqual(binding, {
        actorId: 'p1-guard', targetId, observedTick: 40, intentIndex: index,
        skillSourceHash: name === 'official' ? official : request.bundle.sourceHash,
      }, name);
      if (name === 'official' || name === 'authored') {
        assert.equal(reasonCode, undefined);
        assert.deepEqual(actual, steps);
      } else {
        assert.equal(reasonCode, ['async', 'thrown'].includes(name) ? 'chant-error' : 'chant-mismatch', name);
        if (name === 'forged') assert.deepEqual(actual, []);
        if (name === 'incomplete') assert.deepEqual(actual, steps.slice(0, 2));
        if (mixed || name === 'cloned') assert.deepEqual(actual[1], { op: 'pipeline' });
      }
    }
  });
