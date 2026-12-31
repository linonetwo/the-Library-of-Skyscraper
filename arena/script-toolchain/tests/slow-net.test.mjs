import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { compileRule } from '../src/compile.mjs';

const main = `import type { RuleContext, SlowNetRuleDecisionResult } from '@skyscraper/arena-script-sdk';
export function decide(ctx: RuleContext): SlowNetRuleDecisionResult {
  const net = ctx.world.slowNet;
  if (!net?.known || ctx.tick + 1 < net.readyTick || !net.anchors.length) return { intents: [] };
  return { intents: [
    { type: 'cast', skillId: 'blink', actorId: 'other', targetId: 'hall-step:1', priority: 1 },
    { type: 'cast', skillId: 'slow-net', actorId: net.actorId, targetId: net.anchors[0].id, priority: 2 },
  ] };
}`;
const custom = `import type { ChantInput, SlowNetChantApi } from '@skyscraper/arena-script-sdk';
export function chantSlowNet(input: ChantInput, api: SlowNetChantApi) {
  const p = api.observe();
  if (p.id === input.targetId && p.x === 16800 && p.y === 15600 && p.z === 0)
    api.decorator(api.pipeline(p));
}`;

async function compile(source) {
  const { bundle, diagnostics } = await compileRule({ files: { 'main.ts': source } });
  assert.deepEqual(diagnostics, []);
  return bundle;
}

test('slow-net is opt-in and its handles are not blink products', async () => {
  await compile(`${main}\n${custom}
import type { BlinkChantApi, BlinkRuleDecisionResult, SlowNetIntentDraft } from '@skyscraper/arena-script-sdk';
function check(net: SlowNetChantApi, blink: BlinkChantApi, intent: SlowNetIntentDraft) {
  // @ts-expect-error Existing blink decisions do not gain slow-net.
  const old: BlinkRuleDecisionResult = { intents: [intent] };
  // @ts-expect-error An observed landing is not a net anchor.
  net.pipeline(blink.observe());
  // @ts-expect-error A blink route cannot complete a net.
  net.decorator(blink.pipeline(blink.observe()));
}`);
});

test('V8 binds a stationary net to its own observation, recipe and source',
  { skip: !process.env.ARENA_SCRIPT_RUNNER }, async () => {
    const anchor = { id: 'net:0', x: 16800, y: 15600, z: 0 };
    const context = { tick: 33, world: {
      blink: { known: true, readyTick: 0, actorId: 'other', landings: [{ ...anchor, id: 'hall-step:1' }] },
      slowNet: { known: true, readyTick: 34, actorId: 'guard', anchors: [anchor] },
    } };
    const hash = async id => createHash('sha256')
      .update(await readFile(new URL(`../../script-sdk/skills/${id}.js`, import.meta.url))).digest('hex');
    const steps = [{ op: 'observe' }, { op: 'pipeline', from: 0 }, { op: 'decorator', from: 1 }];
    for (const skill of ['', custom, custom.replace('api.decorator(api.pipeline(p))', 'api.pipeline(p)')]) {
      const bundle = await compile(`${main}\n${skill}`);
      const { failure, chants } = JSON.parse(execFileSync(process.env.ARENA_SCRIPT_RUNNER, [], {
        input: JSON.stringify({ bundle, context }) + '\n', encoding: 'utf8',
      }));
      assert.equal(failure, undefined);
      assert.equal(chants[0].skillSourceHash, await hash('blink'));
      assert.deepEqual(chants[0].steps, steps);
      const incomplete = skill && skill !== custom;
      assert.deepEqual(chants[1], {
        actorId: 'guard', targetId: anchor.id, observedTick: 33, intentIndex: 1,
        skillSourceHash: skill ? bundle.sourceHash : await hash('slow-net'),
        steps: incomplete ? steps.slice(0, 2) : steps,
        ...(incomplete && { reasonCode: 'chant-mismatch' }),
      });
    }
  });
