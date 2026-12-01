import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { actorFamilyScale, guardPresentation } from '../src/actorScale.ts';
import { registeredAnchorPoint } from '../src/registeredAnchors.ts';
const assetRoot = new URL('../public/assets/', import.meta.url);
const json = async path => JSON.parse(await readFile(new URL(path, assetRoot), 'utf8'));
async function bounds(family, action, layers) {
  const root = `${family}/${action}/`, descriptor = await json(root + 'atlas-budget.json');
  const result = new Map();
  for (const layer of descriptor.layers.filter(l => layers.includes(l.layer))) for (const page of layer.pages) {
    for (const [key, frame] of Object.entries((await json(root + page.json)).frames)) {
      const r = frame.spriteSourceSize;
      if (r.w <= 2 || r.h <= 2) continue; // atlas transparent sentinels
      const id = key.split('/').slice(-2).join('/');
      const old = result.get(id) ?? { top: Infinity, bottom: -Infinity };
      result.set(id, { top: Math.min(old.top, r.y), bottom: Math.max(old.bottom, r.y + r.h) });
    }
  }
  return { descriptor, result };
}
test('eight-direction standing silhouettes share a foot-to-crown ruler', async () => {
  const player = await bounds('iso-v030-base', 'idle', ['body', 'body-front', 'outfit-warden', 'outfit-warden-front', 'hair-ivory-back', 'hair-ivory-front']);
  const guard = await bounds('iso-v030-enemy-eight-final-1f8e013', 'idle', ['body', 'body-front']);
  for (const direction of player.descriptor.directions) {
    const key = `${direction}/00`;
    const playerHeight = (player.descriptor.groundPivot[1] - player.result.get(key).top) * actorFamilyScale.player;
    const guardHeight = (guard.descriptor.groundPivot[1] - guard.result.get(key).top) * actorFamilyScale.libraryGuard;
    assert.ok(guardHeight / playerHeight >= .95 && guardHeight / playerHeight <= 1.05,
      `${key}: player ${playerHeight}, guard ${guardHeight}`);
    assert.ok(guardPresentation.healthY + 5 <= -guardHeight - 3, `${key}: health bar clears crown`);
    // 13px type with 4px outline: reserve a conservative 20px label box.
    assert.ok(guardPresentation.titleY + 10 <= guardPresentation.healthY - 2);
  }
});
test('fixed family calibration preserves authored pose variation and exact foot origin', async () => {
  for (const action of ['idle', 'walk', 'attack', 'hit', 'down']) {
    const { descriptor, result } = await bounds('iso-v030-enemy-eight-final-1f8e013', action, ['body', 'body-front']);
    for (const direction of descriptor.directions) for (let frame = 0; frame < descriptor.clip.frameCount; frame++) {
      assert.ok(result.has(`${direction}/${String(frame).padStart(2, '0')}`));
      const foot = { x: 321, y: 654 };
      assert.deepEqual(registeredAnchorPoint(foot, descriptor.groundPivot, descriptor.groundPivot,
        descriptor.renderScale * actorFamilyScale.libraryGuard), foot);
    }
  }
  assert.equal(guardPresentation.scale, 1.25);
  assert.ok(guardPresentation.titleY < -135);
});
test('player walk and cast anchor registrations retain native scale and foot alignment', async () => {
  const index = await json('iso-v030-base/index.json');
  const study = await json('iso-v070-combat-study/index.json');
  for (const entry of [...index.clips.filter(c => ['idle', 'walk'].includes(c.action)), ...study.clips]) {
    const descriptor = await json(entry.root.replace('/assets/', '') + '/' + entry.descriptor);
    const foot = { x: -42, y: 73 };
    assert.equal(actorFamilyScale.player, 1);
    assert.deepEqual(registeredAnchorPoint(foot, descriptor.groundPivot, descriptor.groundPivot,
      descriptor.renderScale * actorFamilyScale.player), foot);
    for (const frames of Object.values(descriptor.anchorsByDirection ?? {})) for (const frame of frames) {
      if (!frame.staffTip) continue;
      const tip = registeredAnchorPoint(foot, frame.staffTip, descriptor.groundPivot,
        descriptor.renderScale * actorFamilyScale.player);
      assert.equal(tip.x, foot.x + (frame.staffTip[0] - descriptor.groundPivot[0]) * descriptor.renderScale);
      assert.equal(tip.y, foot.y + (frame.staffTip[1] - descriptor.groundPivot[1]) * descriptor.renderScale);
    }
  }
});
