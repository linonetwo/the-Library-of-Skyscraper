import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { seasonAuth } from '../tools/season-auth.mjs';
import { call, connect } from './mcp-client.mjs';

async function config(t, origin, cookie) {
  const dir = await mkdtemp(join(tmpdir(), 'mcp-edge-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'account.json');
  await writeFile(file, JSON.stringify({ origin, cookie }), { mode: 0o600 });
  return file;
}

test('invalid, insecure or mismatched account configuration fails closed without echoing input', async t => {
  const origin = 'https://example.org';
  const file = await config(t, origin, 'dev=PRIVATE');
  const reject = (base = origin) => assert.throws(() => seasonAuth(file, base),
    error => error.message.startsWith('Invalid ARENA_SEASON_AUTH_FILE') && !error.message.includes('PRIVATE'));
  reject('https://elsewhere.example');
  if (process.getuid) {
    await chmod(file, 0o644);
    reject();
    await chmod(file, 0o600);
  }
  for (const data of ['PRIVATE', JSON.stringify({ origin, cookie: 'dev=PRIVATE\r\nX: 1' }),
    JSON.stringify({ origin, cookie: 'dev=PRIVATE; other=2' })]) {
    await writeFile(file, data);
    reject();
  }
  await writeFile(file, JSON.stringify({ origin: 'http://example.org', cookie: 'dev=PRIVATE' }));
  reject('http://example.org');
});

test('edge stdio: cookie only on same-origin join; no anonymous fallback, redirect or credential output', async t => {
  const seasonId = 'test-120';
  let mode, joins = 0, redirected = false;
  const gateway = createServer((req, res) => {
    const { cookie, origin, authorization } = req.headers;
    if (req.url.endsWith('/join')) {
      assert.equal(origin, base);
      assert.equal(cookie, 'dev=PRIVATE');
      assert.equal(authorization, undefined);
      if (++joins === 1) return res.end(JSON.stringify({ seasonId, playerId: 'p1', token: 'SECRET', cookie }));
      if (joins === 2) return res.writeHead(401).end(cookie);
      return res.writeHead(307, { location: '/redirect' }).end();
    }
    if (req.url === '/redirect') redirected = true;
    assert.equal(cookie, undefined);
    if (req.url === '/api/seasons') return res.end(JSON.stringify({ joinMode: mode }));
    assert.equal(authorization, 'Bearer SECRET');
    res.end('{"tick":1}');
  });
  await new Promise(resolve => gateway.listen(0, '127.0.0.1', resolve));
  t.after(() => gateway.close());
  const base = `http://127.0.0.1:${gateway.address().port}`;
  const file = await config(t, base, 'dev=PRIVATE');
  const { client, stderr } = await connect(base, { ARENA_SEASON_AUTH_FILE: file });
  t.after(() => client.close());
  await writeFile(file, '{}'); // startup snapshot, not a per-call account switch
  const joinSeat = () => call(client, 'Season.join', { seasonId });
  await assert.rejects(joinSeat(), /expected an edge gateway/);
  assert.equal(joins, 0);
  mode = 'edge';
  const seat = await joinSeat();
  assert.deepEqual(seat, { handle: seat.handle, seasonId, playerId: 'p1' });
  assert.equal((await call(client, 'Season.state', { handle: seat.handle })).tick, 1);
  for (const message of [/HTTP 401/, /request failed/]) {
    const error = await client.callTool({ name: 'Season.join', arguments: { seasonId } });
    assert.equal(error.isError, true);
    assert.match(error.content[0].text, message);
    assert.doesNotMatch(JSON.stringify(error), /PRIVATE|SECRET/);
  }
  assert.equal(redirected, false);
  assert.doesNotMatch(stderr(), /PRIVATE|SECRET/);
});

const gatewayDir = process.env.ARENA_TEST_GATEWAY_DIR;
const binary = process.env.ARENA_TEST_AUTHORITY;
test('edge gateway: a second stdio device reclaims a full seat after restarts',
  { skip: !gatewayDir || !binary }, async t => {
    const load = name => import(pathToFileURL(join(gatewayDir, `${name}.mjs`)));
    const { gateway } = await load('server');
    const { authority } = await load('authority');
    const { identityFromEnv } = await load('identity');
    const key = () => randomBytes(32).toString('base64url');
    const keys = { edgeKey: key(), seatKey: key() };
    const data = await mkdtemp(join(tmpdir(), 'mcp-seat-'));
    let node, proxy, unavailable = false;
    const origin = createServer((req, res) => {
      if (req.url !== '/session') return proxy.emit('request', req, res);
      if (unavailable) return res.writeHead(503).end();
      const subject = { 'dev=a': 'local:1', 'dev=b': 'local:1', 'dev=c': 'local:2' }[req.headers.cookie];
      if (!subject) return res.writeHead(401).end();
      res.end(JSON.stringify({ subject }));
    });
    await new Promise(resolve => origin.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${origin.address().port}`;
    t.after(async () => {
      origin.close();
      await node?.stop();
      await rm(data, { recursive: true, force: true });
    });
    async function start() {
      node = await authority(binary, data, 7, 1, keys);
      proxy = gateway(new Map([['7', node.url]]), identityFromEnv({
        ARENA_GATEWAY_AUTH_URL: `${base}/session`, ARENA_SEASON_EDGE_KEY: keys.edgeKey,
      }));
    }
    async function device(id) {
      const file = await config(t, base, `dev=${id}`);
      const { client, stderr } = await connect(base, { ARENA_SEASON_AUTH_FILE: file });
      t.after(async () => {
        await client.close();
        assert.doesNotMatch(stderr(), /dev=|Bearer|local:/);
      });
      return client;
    }
    await start();
    const a = await device('a');
    const list = await call(a, 'Season.list', {});
    assert.equal(list.joinMode, 'edge');
    const seasonId = list.seasons[0].id;
    const enter = client => call(client, 'Season.join', { seasonId });
    const first = await enter(a);
    assert.equal(first.playerId, 'p1');
    assert.equal((await call(a, 'Season.list', {})).seasons.find(s => s.id === seasonId).admission, 'full');
    await assert.rejects(enter(await device('c')), /HTTP 409/);
    unavailable = true;
    await assert.rejects(enter(a), /HTTP 503/);
    const state = (client, seat) => call(client, 'Season.state', { handle: seat.handle });
    const before = await state(a, first);
    unavailable = false;
    await node.stop();
    await start();
    const b = await device('b');
    await assert.rejects(state(b, first), /Unknown season handle/);
    const second = await enter(b);
    assert.notEqual(second.handle, first.handle);
    assert.deepEqual(second, { ...first, handle: second.handle });
    const after = await state(b, second);
    assert.equal(after.season.players, 1);
    assert.equal(after.player.home, before.player.home);
    assert.equal((await state(a, first)).player.id, after.player.id);
    assert.doesNotMatch(JSON.stringify([first, second, after]), /dev=|Bearer|local:|"token"/);
  });
