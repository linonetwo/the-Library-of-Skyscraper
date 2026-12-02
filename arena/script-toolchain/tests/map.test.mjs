import test from 'node:test';
import assert from 'node:assert/strict';
import { compileRule } from '../src/compile.mjs';

test('map stage rule compiles and enforces the operation contract', async () => {
  const source = `import type { SpanContext, SpanOp } from '@skyscraper/arena-map-sdk';
export function generate(ctx: SpanContext): SpanOp[] {
  const well = ctx.volumes.byTag('archive-well')[0];
  const spans = ctx.candidates.bridgeSpans(well.id, { widthCells: 2 });
  if (!spans.length) return [];
  const choice = spans[ctx.rng('bridge').int(0, spans.length)];
  return [{ op: 'placeSpan', key: 'bridge', candidateId: choice.id, prefabId: 'bridge-2' }];
}`;
  const good = await compileRule({ projectKind: 'map-rule', files: { 'main.ts': source } });
  assert.deepEqual(good.diagnostics, []);
  assert.match(good.bundle.code, /generate:/);
  const bad = await compileRule({ projectKind: 'map-rule', files: { 'main.ts': source.replace('placeSpan', 'arbitraryWrite') } });
  assert.equal(bad.bundle, undefined);
  const action = await compileRule({ files: { 'main.ts': source } });
  assert.equal(action.bundle, undefined);
});

test('map entry requires synchronous generate', async () => {
  for (const source of ['export function decide() { return { intents: [] }; }', 'export async function generate() { return []; }']) {
    const result = await compileRule({ projectKind: 'map-rule', files: { 'main.ts': source } });
    assert.equal(result.bundle, undefined);
  }
});

 test('rejects stage mismatches, role APIs, and untyped contexts', async () => {
  const cases = [
    `import type { SpanContext } from '@skyscraper/arena-map-sdk'; export function generate(ctx: SpanContext) { return [{ op: 'placeSlot' as const, key: 'x', candidateId: 'y' }]; }`,
    `import type { MacroContext } from '@skyscraper/arena-map-sdk'; export function generate(ctx: MacroContext) { ctx.candidates.bridgeSpans('a', { widthCells: 2 }); return []; }`,
    `import type { SpanContext } from '@skyscraper/arena-map-sdk'; export function generate(ctx: SpanContext) { ctx.command.move(); return []; }`,
    `export function generate(ctx: any) { return []; }`,
  ];
  for (const source of cases) {
    const result = await compileRule({ projectKind: 'map-rule', files: { 'main.ts': source } });
    assert.equal(result.bundle, undefined, source);
    assert.ok(result.diagnostics.some(d => d.severity === 'error'));
  }
});
