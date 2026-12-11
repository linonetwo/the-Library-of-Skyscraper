import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { wellFixture } from '../src/tower/mapTypes.ts';
import { screenRay, supportAt, traceGeometry, traceSight } from '../src/tower/worldGeometry.ts';
const map = wellFixture;
test('shared well: real bridge blocks A ray; hole exposes B, cutaway exposes A', () => {
  const a = screenRay(-64, 736, 12000), b = screenRay(128, 704, 12000);
  // Real holes in both upper slabs; no filtering for the exterior view.
  const cut = new Set();
  assert.equal(traceGeometry(map, a, 1, cut)[0].id, 'F1/bridge');
  assert.equal(traceGeometry(map, b, 1, cut)[0].id, 'F0/slab');
  cut.add('F1/bridge');
  const hit = traceGeometry(map, a, 1, cut)[0];
  assert.equal(hit.id, 'F0/slab');
  assert.ok(Math.abs(hit.point.x - 11000) < 1e-8);
  assert.ok(Math.abs(hit.point.y - 12000) < 1e-8);
});
test('same XY has distinct standing surfaces; hole supplies no support', () => {
  for (const id of ['under-bridge', 'on-bridge']) {
    const marker = map.markers.find(m => m.id === id);
    assert.equal(supportAt(map, marker.point)?.id, marker.surfaceId);
  }
  assert.equal(supportAt(map, { x: 18000, y: 14000, z: 4000 }), undefined);
  assert.equal(supportAt(map, { x: 18000, y: 16000, z: 2000 }), undefined);
});
test('LOS distinguishes slab, hole and bookshelf, not volume membership', () => {
  assert.equal(traceSight(map, { x: 18000, y: 16000, z: 1000 }, { x: 18000, y: 16000, z: 5000 }), false);
  assert.equal(traceSight(map, { x: 18000, y: 14000, z: 1000 }, { x: 18000, y: 14000, z: 5000 }), true);
  assert.equal(traceSight(map, { x: 3000, y: 15000, z: 9000 }, { x: 7000, y: 15000, z: 9000 }), false);
});
test('negative cell edge and hole use half-open bounds', () => {
  const local = structuredClone(map);
  local.surfaces = [{ ...map.surfaces[0], cellsOrStrip: [{ v: -1, uMin: -2, uMax: 0 }] }];
  assert.ok(supportAt(local, { x: -2500, y: -1500, z: 0 }));
  assert.equal(supportAt(local, { x: -500, y: -1000, z: 0 }), undefined);
  assert.equal(supportAt(local, { x: -2000, y: -500, z: 0 }), undefined);
  assert.equal(traceGeometry(local, { origin: { x: -500, y: -1000, z: 1000 }, direction: { x: 0, y: 0, z: -1 } }).length, 0);
});
test('all fixture endpoints and slots stand on their declared surface', () => {
  for (const p of map.portals) for (const e of [p.from, p.to]) {
    assert.equal(supportAt(map, e.anchorXYZ)?.id, e.surfaceId);
    assert.equal(map.surfaces.find(s => s.id === e.surfaceId)?.roomId, e.roomId);
  }
  for (const s of map.slots) assert.equal(supportAt(map, s.anchorXYZ)?.id, s.surfaceId);
});
test('published PRNG vectors recompute words, rejection consumption and successive calls', () => {
  const data = JSON.parse(readFileSync(new URL('../../shared/tower-map/prng-v1-vectors.json', import.meta.url)));
  let rejected = 0;
  for (const vector of data.vectors) {
    let counter = 0;
    for (const draw of vector.draws) {
      const width = draw.hi - draw.lo, limit = 2 ** 32 - (2 ** 32 % width);
      for (let i = 0; i < draw.words.length; i++) {
        const word = createHash('sha256').update(JSON.stringify([...vector.key, counter])).digest().readUInt32BE(0);
        assert.deepEqual(draw.words[i], { counter, word });
        counter++;
        if (i < draw.words.length - 1) { assert.ok(word >= limit); rejected++; }
        else { assert.ok(word < limit); assert.equal(draw.result, draw.lo + word % width); }
      }
      assert.equal(counter, draw.nextCounter);
    }
  }
  assert.ok(rejected > 0, 'golden vectors exercise rejection, not just modulo');
});

test('ASCII ID ties and six-floor ray origin are independent of locale and map height', () => {
  const local = structuredClone(map);
  local.surfaces = ['a', 'Z', '-'].map(id => ({ ...map.surfaces[0], id }));
  local.solids = [];
  assert.deepEqual(traceGeometry(local, screenRay(-64, 736, 24000)).map(h => h.id), ['-', 'Z', 'a']);
  assert.equal(supportAt(local, { x: 11000, y: 12000, z: 0 })?.id, '-');
  assert.equal(supportAt(local, { x: 11000, y: 12000, z: 0 }, 'a')?.id, 'a');
  assert.equal(traceGeometry(map, screenRay(-64, 736, 24000))[0].id, 'F1/bridge');
});
