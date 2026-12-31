import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { link, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cold } from '../tools/season-cold.mjs';

const cli = fileURLToPath(new URL('../tools/season-cold.mjs', import.meta.url));
const receipt = 'seasons/official-7/official-7-0.receipts/private-name';
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'cold-unit-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const [a, copy, b] = ['a', 'copy', 'b'].map(name => join(dir, name));
  await mkdir(join(a, receipt, '..'), { recursive: true });
  await mkdir(join(a, 'empty'));
  await writeFile(join(a, receipt), 'private-body');
  await writeFile(join(a, 'seasons/official-7/official-7-0.json'), '{}');
  await writeFile(join(a, 'seasons/official-7/official-7-0.results'), '{}');
  await writeFile(join(a, '.extra'), Buffer.from([0, 255]));
  return { a, copy, b };
}

test('cold CLI: private whole-tree round trip and aggregate-only progress', async t => {
  const { a, copy, b } = await fixture(t);
  function run(...args) {
    const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
    assert.doesNotMatch(result.stdout + result.stderr, /private-|official-7/);
    assert.equal(result.status, 0, result.stderr);
    const rows = result.stdout.trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(rows.map(row => row.phase), ['scan', 'copy', 'verify', 'complete']);
    return rows.at(-1);
  }
  const saved = run('backup', a, copy, '--stopped');
  assert.deepEqual([saved.files, saved.results, saved.receipts], [4, 1, 1]);
  await mkdir(b);
  assert.equal(run('restore', copy, b, saved.digest).digest, saved.digest);
  assert.equal((await stat(b)).mode & 0o077, 0);
  assert.deepEqual(await readdir(join(b, 'empty')), []);
  assert.deepEqual(await readFile(join(b, '.extra')), Buffer.from([0, 255]));
  for (const dir of [a, copy, b]) assert.equal(await readFile(join(dir, receipt), 'utf8'), 'private-body');
});

test('missing, changed or extra files never reach destination', async t => {
  const { a, copy, b } = await fixture(t);
  const { digest } = await cold(['backup', a, copy, '--stopped']);
  const restore = () => cold(['restore', copy, b, digest]);
  await writeFile(join(copy, receipt), 'private-edit');
  await assert.rejects(restore, /digest-mismatch/);
  await unlink(join(copy, receipt));
  await assert.rejects(restore, /digest-mismatch/);
  await writeFile(join(copy, receipt), 'private-body');
  await mkdir(join(copy, 'unexpected'));
  await assert.rejects(restore, /digest-mismatch/);
  await assert.rejects(stat(b), { code: 'ENOENT' });
});

test('a late writer aborts publication even after staging finished', async t => {
  const { a, copy } = await fixture(t);
  await assert.rejects(cold(['backup', a, copy, '--stopped'], row => {
    if (row.phase === 'verify') writeFileSync(join(a, receipt), 'changed');
  }), /digest-mismatch/);
  await assert.rejects(stat(copy), { code: 'ENOENT' });
  assert.equal(await readFile(join(a, receipt), 'utf8'), 'changed');
});

test('require shutdown acknowledgement; reject overlap, links and nonempty targets', async t => {
  const { a, copy, b } = await fixture(t);
  const backup = target => cold(['backup', a, target, '--stopped']);
  await assert.rejects(cold(['backup', a, copy, '--live']), /confirmation/);
  await assert.rejects(backup(a), /overlap/);
  await symlink(a, b);
  await assert.rejects(backup(join(b, 'nested')), /overlap/);
  await symlink(b, join(a, 'loop'));
  await assert.rejects(backup(copy), /unsafe-entry/);
  await unlink(join(a, 'loop'));
  await link(join(a, receipt), join(a, 'alias'));
  await assert.rejects(backup(copy), /unsafe-entry/);
  await unlink(join(a, 'alias'));
  const { digest } = await backup(copy);
  await assert.rejects(backup(copy), /destination-not-empty/);
  await assert.rejects(cold(['restore', copy, a, digest]), /destination-not-empty/);
  await assert.rejects(cold(['restore', copy, b, digest]), /destination-not-empty/);
  assert.equal(await readFile(join(a, receipt), 'utf8'), 'private-body');
});
