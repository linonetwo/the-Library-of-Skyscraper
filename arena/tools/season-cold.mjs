import { createHash } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { chmod, copyFile, lstat, mkdir, mkdtemp, open, readdir, realpath, rename } from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

function check(ok, reason) {
  if (!ok) throw Error(reason);
}

async function snapshot(root) {
  const tree = createHash('sha256').update('arena-cold-v1\n');
  const entries = [];
  let bytes = 0, files = 0, checkpoints = 0, results = 0, receipts = 0;
  async function walk(dir) {
    for (const name of (await readdir(join(root, dir))).sort()) {
      check(!name.includes('\uFFFD'), 'unsupported-filename');
      const path = join(dir, name);
      const full = join(root, path);
      const stat = await lstat(full);
      const folder = stat.isDirectory();
      check(folder || (stat.isFile() && stat.nlink === 1), 'unsafe-entry');
      entries.push({ path, folder });
      tree.update(JSON.stringify([path, folder ? 'dir' : 'file', folder ? 0 : stat.size]));
      if (folder) {
        await walk(path);
      } else {
        const hash = createHash('sha256');
        for await (const chunk of createReadStream(full)) hash.update(chunk);
        tree.update(hash.digest());
        files++;
        bytes += stat.size;
        if (/^seasons\/[^/]+\/[^/]+\.json$/.test(path)) checkpoints++;
        if (path.endsWith('.results')) results++;
        if (dir.endsWith('.receipts')) receipts++;
      }
    }
  }
  await walk('');
  check(checkpoints > 0, 'no-season-checkpoint');
  return { entries, summary: { files, bytes, checkpoints, results, receipts, digest: tree.digest('hex') } };
}

export async function verify(root, digest) {
  check((await snapshot(root)).summary.digest === digest, 'digest-mismatch');
}

async function sync(path) {
  const handle = await open(path, 'r');
  try { await handle.sync(); } finally { await handle.close(); }
}

async function empty(path) {
  const stat = await lstat(path).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (stat) check(stat.isDirectory() && !(await readdir(path)).length, 'destination-not-empty');
}

export async function cold(args, report = () => {}) {
  const [action, source, target, proof] = args;
  check(args.length === 4 && ['backup', 'restore'].includes(action), 'usage');
  check(action === 'backup' ? proof === '--stopped' : /^[0-9a-f]{64}$/.test(proof), 'confirmation-or-digest');
  const start = performance.now();
  const progress = (phase, fields) => {
    const row = { action, phase, elapsedMs: Math.round(performance.now() - start), ...fields };
    report(row);
    return row;
  };
  const root = await realpath(source);
  check(root !== sep && (await lstat(resolve(source))).isDirectory(), 'unsafe-source');
  check((await lstat(join(root, 'seasons'))).isDirectory(), 'unsafe-seasons');
  const parent = await realpath(dirname(resolve(target)));
  const dest = join(parent, basename(resolve(target)));
  check(root !== dest && !dest.startsWith(root + sep) && !root.startsWith(dest + sep), 'overlap');
  await empty(dest);
  progress('scan');
  const { entries, summary } = await snapshot(root);
  check(action === 'backup' || summary.digest === proof, 'digest-mismatch');
  progress('copy', { files: summary.files, bytes: summary.bytes });
  const stage = await mkdtemp(join(parent, '.cold-partial-'));
  let copied = 0;
  for (const { path, folder } of entries) {
    const to = join(stage, path);
    if (folder) await mkdir(to, { mode: 0o700 });
    else {
      await copyFile(join(root, path), to, constants.COPYFILE_EXCL);
      await chmod(to, 0o600);
      await sync(to);
      if (++copied % 100 === 0) progress('copy', { copied, files: summary.files });
    }
  }
  for (const { path, folder } of entries.reverse()) if (folder) await sync(join(stage, path));
  await sync(stage);
  progress('verify');
  await verify(stage, summary.digest);
  await verify(root, summary.digest);
  await empty(dest);
  await rename(stage, dest);
  await sync(parent);
  return progress('complete', summary);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  cold(process.argv.slice(2), row => console.log(JSON.stringify(row))).catch(error => {
    console.error(JSON.stringify({ phase: 'failed', reason: error.code || error.message }));
    process.exitCode = 1;
  });
}
