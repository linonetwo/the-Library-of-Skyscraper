import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { compileRule } from '../../script-toolchain/src/compile.mjs';

const runner = process.env.ARENA_SCRIPT_RUNNER;
const { vectors } = JSON.parse(readFileSync(new URL(
  '../../shared/tower-map/prng-v1-vectors.json', import.meta.url,
)));

test('compiled span rules replay identically and follow every v1 RNG vector', { skip: !runner }, async () => {
  const { bundle, diagnostics } = await compileRule({
    projectKind: 'map-rule',
    files: { 'main.ts': `
      import type { SpanContext, SpanOp } from '@skyscraper/arena-map-sdk';
      export function generate(ctx: SpanContext): SpanOp[] {
        const well = ctx.volumes.byTag('archive-well')[0];
        const spans = ctx.candidates.bridgeSpans(well.id, { widthCells: 2 });
        if (spans.length !== 2 || spans[0].id !== 'a') throw new Error('candidate order');
        const results = [ctx.rng('choice').int(0, 10), ctx.rng('choice').int(-10, 10),
          ctx.rng('choice').int(0, 2147483649)];
        return results.map((value, i) => ({ op: 'placeSpan', key: 'draw-' + i + ':' + value,
          candidateId: spans[Math.abs(value) % spans.length].id, prefabId: 'bridge' }));
      }` },
  });
  assert.deepEqual(diagnostics, []);
  const requests = vectors.map(({ key: [seedHex, stage, ruleId, zoneKey, attempt] }) => ({
    kind: 'generateMap', stage, ruleId, bundle,
    context: { seedHex, zoneKey, attempt,
      volumes: [{ id: 'well', tags: ['archive-well'] }],
      candidates: [
        { id: 'b', op: 'placeSpan', volumeId: 'well', widthCells: 2 },
        { id: 'excluded', op: 'placeSpan', volumeId: 'well', widthCells: 1 },
        { id: 'a', op: 'placeSpan', volumeId: 'well', widthCells: 2 },
      ],
    },
  }));
  const replay = spawnSync(runner, [], {
    input: [...requests, ...requests, { ...requests[0], stage: 'stock' },
      { bundle: { sourceHash: 'legacy', code: 'var __arenaRule = {decide: c => ({tick: c.tick})};' },
        context: { tick: 7 } }].map(value => JSON.stringify(value)).join('\n') + '\n',
    encoding: 'utf8',
    timeout: 30_000,
  });
  assert.equal(replay.status, 0, replay.stderr);
  const responses = replay.stdout.trim().split('\n').map(JSON.parse);
  for (const [i, vector] of vectors.entries()) {
    assert.equal(responses[i].failure, undefined, JSON.stringify(responses[i].failure));
    assert.equal(responses[i].chants, undefined);
    assert.deepEqual(responses[i].decision, responses[i + vectors.length].decision);
    assert.deepEqual(responses[i].decision.map(op => op.key), vector.draws.map(
      (draw, index) => 'draw-' + index + ':' + draw.result,
    ));
  }
  assert.equal(responses.at(-2).failure.kind, 'runtime');
  assert.deepEqual(responses.at(-1).decision, { tick: 7 });
});
