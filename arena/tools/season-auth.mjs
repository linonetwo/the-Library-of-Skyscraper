import { constants, closeSync, fstatSync, openSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { serviceOrigin } from './origins.mjs';

// One explicitly provisioned gateway session per stdio process. Never read
// browser storage, infer an account from tool arguments or follow a symlink.
export function seasonAuth(path, base) {
  if (path === undefined) return;
  let fd;
  try {
    if (!isAbsolute(path)) throw new Error();
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > 16384 ||
        (process.getuid && (stat.uid !== process.getuid() || (stat.mode & 0o077)))) throw new Error();
    const { origin, cookie } = z.object({
      origin: z.string(),
      cookie: z.string().regex(/^[\w!#$%&'*+.^`|~-]+=[\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]+$/),
    }).strict().parse(JSON.parse(readFileSync(fd, 'utf8')));
    if (serviceOrigin(origin, 'origin') !== base) throw new Error();
    const url = new URL(base);
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
      throw new Error();
    return { Origin: base, Cookie: cookie };
  } catch {
    throw new Error('Invalid ARENA_SEASON_AUTH_FILE; check private file permissions, origin and cookie');
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
