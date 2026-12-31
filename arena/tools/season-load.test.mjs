import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

async function fixture(t, mode) {
  const dir = await mkdtemp(join(tmpdir(), 'season-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'report.json');
  const result = await promisify(execFile)(process.execPath, [
    'season-load.mjs', '--binary', './season-dummy.mjs', '--players', '3',
    '--scripts', '1', '--rounds', '2', '--report', path,
  ], {
    cwd: import.meta.dirname, timeout: 25000,
    env: { ...process.env, TMPDIR: dir, SEASON_FIXTURE: mode },
  }).catch(error => error);
  const text = await readFile(path, 'utf8');
  assert.doesNotMatch(text + result.stdout + result.stderr, /secret-marker/);
  assert.deepEqual(await readdir(dir), ['report.json']);
  assert.equal(result.code ?? 0, mode === 'ok' ? 0 : 1);
  const report = JSON.parse(text);
  assert.equal(report.ok, mode === 'ok');
  return report;
}

test('local authority lifecycle', { concurrency: true }, async t => {
  await Promise.all([
    t.test('mixed teams, disconnect and fresh ticks after restart', async t => {
      const { recovered, requestsMs: r, teams, ticks, scriptEffects } = await fixture(t, 'ok');
      assert.deepEqual(scriptEffects, {
        beforeRestart: { active: 1, loaded: 1, moved: 0, materialsGained: 0 },
        afterRestart: { active: 1, loaded: 0, moved: 0, materialsGained: 1 },
      });
      assert.equal(recovered, 3);
      assert.deepEqual(teams, { scripted: 1, preset: 2 });
      assert.deepEqual([r.join.count, r.plan.count, r.scripts.count, r.poll.count,
        r.online.count, r.reconnect.count, r.restore.count, r.postRestart.count],
      [3, 3, 1, 6, 2, 3, 3, 6]);
      assert.ok(ticks.postRestart.min > ticks.restore.max);
      for (const { p50, p95, p99, failed } of Object.values(r)) {
        assert.ok(p50 >= 0 && p50 <= p95 && p95 <= p99);
        assert.equal(failed, 0);
      }
    }),
    t.test('counts all original tokens even if one fails', async t => {
      const r = await fixture(t, 'lost');
      assert.equal(r.recovered, 2);
      assert.equal(r.requestsMs.restore.failures.http401, 1);
    }),
    ...[
      ['idle', 0, 0],
      ['stoppedAfter', 1, 0],
      ['stoppedBefore', 0, 1],
    ].map(([mode, before, after]) => t.test(`${mode}: isolate script effects across restart`, async t => {
      const r = await fixture(t, mode);
      assert.equal(r.phase, 'scriptEffects');
      assert.equal(r.scriptEffects.beforeRestart.active, before);
      assert.equal(r.scriptEffects.afterRestart.active, after);
      assert.equal(r.scriptEffects.afterRestart.moved, 0);
    })),
    ...[
      ['wrong', 'plan', 'identity', 3],
      ['stall', 'poll', 'noProgress', 3],
      ['frozen', 'postRestart', 'noProgress', 3],
      ['skew', 'restore', 'materialsRestore', 1],
      ['redirect', 'list', 'http302', 1],
    ].map(([mode, group, failure, count]) => t.test(mode, async t => {
      const r = await fixture(t, mode);
      assert.equal(r.requestsMs[group].failures[failure], count);
    })),
  ]);
});
