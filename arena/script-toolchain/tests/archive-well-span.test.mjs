import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { compileRule } from '../src/compile.mjs';

test('archive well span rule compiles and selects allowed two-cell candidates', async () => {
  const source = await readFile(new URL('../../shared/tower-map/packs/tower-short-v1/rules/archive-well-span.ts', import.meta.url), 'utf8');
  const result = await compileRule({ projectKind: 'map-rule', files: { 'main.ts': source } });
  assert.deepEqual(result.diagnostics, []);
  const sandbox = {};
  vm.runInNewContext(result.bundle.code, sandbox);
  const streams = [];
  const calls = [];
  const output = sandbox.__arenaRule.generate({
    stage: 'span', volumes: { byTag: tag => { assert.equal(tag, 'archive-well'); return [{ id: 'a' }, { id: 'b' }]; } },
    candidates: { bridgeSpans: (id, options) => { calls.push([id, options.widthCells]); return id === 'a' ? [{ id: 'first' }, { id: 'second' }] : []; } },
    rng: name => { streams.push(name); return { int: (lo, hi) => { assert.equal(lo, 0); assert.equal(hi, 2); return 1; } }; },
  });
  assert.deepEqual(calls, [['a', 2], ['b', 2]]);
  assert.deepEqual(streams, ['archive-well-bridge:a']);
  assert.deepEqual(JSON.parse(JSON.stringify(output)), [{ op: 'placeSpan', key: 'archive-well-bridge:a', candidateId: 'second', prefabId: 'brass-bridge-2' }]);
});
