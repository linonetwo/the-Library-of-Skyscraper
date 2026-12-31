import assert from 'node:assert/strict';

export async function checkPreview(call, seat, other, files, sourceHash) {
  const { handle } = seat;
  const before = await call('versions', { handle });
  const same = await call('preview', { handle, files });
  assert.equal(same.active.sourceHash, sourceHash);
  assert.equal(same.active.error, null);
  assert.deepEqual(same.active, same.draft);
  const trial = await call('preview', {
    handle, entry: 'trial.ts',
    files: { 'trial.ts': 'export function decide() { return { intents: [], memoryPatch: { set: { trial: 1 } } }; }' },
  });
  const { active, draft } = trial;
  assert.equal(active.sourceHash, sourceHash);
  assert.equal(active.error, null);
  assert.equal(draft.error, null);
  assert.notEqual(draft.sourceHash, sourceHash);
  assert.equal(draft.memoryBytes, Buffer.byteLength('{"trial":1}'));
  assert.deepEqual(Object.keys(draft.orders), Object.keys(active.orders));
  assert.equal(Object.keys(active.orders).length, 3);
  for (const [id, order] of Object.entries(draft.orders)) {
    assert(id.startsWith(`${seat.playerId}-`));
    assert.equal(order.type, 'wait');
  }
  assert(Object.values(active.orders).some(order => order.type !== 'wait'));
  console.log('Same-tick trial:', JSON.stringify(trial));
  const failed = await call('preview', {
    handle, files: { 'main.ts': `export function decide() {
      return { intents: [{ type: "gather" as const, actorId: "not-my-actor", priority: 1 }] };
    }` },
  });
  assert(failed.draft.error);
  assert.equal(failed.active.error, null);
  await assert.rejects(call('preview', { handle, files: { 'main.ts': 'export function decide(' } }), /HTTP 422/);
  assert.deepEqual(await call('versions', { handle }), before);
  assert.deepEqual(await call('source', { handle }), { files, entry: 'main.ts' });
  assert.equal((await call('state', { handle })).script.lastError, null);
  assert.deepEqual((await call('versions', { handle: other.handle })).versions, []);
  assert.equal((await call('state', { handle: other.handle })).player.plan.study, 'logistics');
  console.log('Preview isolation OK: same hash, runtime error, HTTP 422, unchanged projects and plans');
}
