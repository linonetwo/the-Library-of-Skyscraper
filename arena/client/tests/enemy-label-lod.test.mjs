import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enemyNameVisible } from '../src/enemyLabelLod.ts';
test('guard names appear for hover, selected or aimed enemy while ordinary guards stay quiet', () => {
  const aimed = new Set(['target']);
  assert.equal(enemyNameVisible('ordinary', false, undefined, aimed), false);
  assert.equal(enemyNameVisible('ordinary', true, undefined, aimed), true);
  assert.equal(enemyNameVisible('selected', false, 'selected', aimed), true);
  assert.equal(enemyNameVisible('target', false, undefined, aimed), true);
  assert.equal(enemyNameVisible('other', false, 'selected', aimed), false);
  assert.equal(enemyNameVisible('target', false, undefined, new Set()), false);
});
