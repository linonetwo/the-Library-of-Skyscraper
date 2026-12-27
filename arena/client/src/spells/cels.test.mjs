import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inkPoses, tipAt } from './demo/cels.ts';

test('the six crystal centers use the same ground pivot and scale as the art', () => {
  const foot = { x: 240, y: 340 };
  const measured = [[279.5,211],[281,198.5],[321,205],[355,227.5],[338.5,271],[284,208]];
  for (const [pose, [x, y]] of measured.entries()) {
    assert.deepEqual(tipAt(foot, pose), { x, y });
  }
});

test('contact holds both drawings and stroke, followed by recoil, landing and recovery', () => {
  const sample = t => inkPoses(t, false, false);
  const contact = sample(2);
  assert.deepEqual(contact, { cast: 3, hit: 1, age: 0 });
  assert.deepEqual(sample(2.11), contact);
  const times = [0, 1.25, 1.94, 2, 2.16, 2.4, 2.65, 3.1, 3.5];
  const poses = times.map(sample);
  assert.deepEqual(poses.map(p => p.cast), [0,1,2,3,3,4,4,5,0]);
  assert.deepEqual(poses.map(p => p.hit), [0,0,0,1,2,3,4,5,0]);
  assert.deepEqual(times.toReversed().map(sample), poses.toReversed());
});

test('interrupt never projects the thrust or a reaction; reduced motion returns to rest', () => {
  for (const reduced of [true, false]) {
    for (let i=0; i<400; i++) {
      const {cast,hit} = inkPoses(i/100, true, reduced);
      assert.equal(hit, 0);
      assert.ok(cast !== 3 && cast !== 4);
    }
    assert.equal(inkPoses(3.9, false, reduced).hit, 0);
  }
});
