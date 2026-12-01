import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wellFixture } from '../src/tower/mapTypes.ts';
import { canonicalMapJson, geometryHash } from '../src/tower/mapIdentity.ts';
const golden = JSON.parse(readFileSync(new URL('../../shared/tower-map/identity-v1-golden.json', import.meta.url)));
test('browser-capable TS SHA256 matches Rust whole-fixture golden', async () => {
  assert.equal(await geometryHash(wellFixture), golden.geometryHash);
  assert.equal(new TextEncoder().encode(canonicalMapJson(wellFixture)).length, golden.canonicalUtf8Bytes);
  assert.deepEqual(JSON.parse(canonicalMapJson(wellFixture)).markers.map(m => m.id), ['A', 'B', 'on-bridge', 'under-bridge']);
});
test('sets and runs normalize; semantic sequences stay ordered; visual/marker facts affect identity', async () => {
  const map = structuredClone(wellFixture);
  map.surfaces.reverse(); map.surfaces[0].cellsOrStrip.reverse(); map.zones[0].floorIds.reverse();
  assert.equal(await geometryHash(map), golden.geometryHash);
  assert.notEqual(canonicalMapJson({ path: [1, 2] }), canonicalMapJson({ path: [2, 1] }));
  map.solids[0].visualRef = 'alternate';
  assert.notEqual(await geometryHash(map), golden.geometryHash);
  map.solids[0].visualRef = wellFixture.solids[0].visualRef;
  map.markers[0].point.x++;
  assert.notEqual(await geometryHash(map), golden.geometryHash);
});
test('noninteger, unsafe and duplicate-ID inputs fail consistently', () => {
  for (const value of [NaN, 1.5, 9007199254740992]) assert.throws(() => canonicalMapJson({ x: value }));
  assert.throws(() => canonicalMapJson({ floors: [{ id: 'x' }, { id: 'x' }] }));
});
