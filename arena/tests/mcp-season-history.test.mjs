import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { call, connect } from './mcp-client.mjs';

test('Season study and private version history use the seat over stdio', async t => {
  const seasonId = 'test-123';
  const root = `/api/seasons/${seasonId}`;
  const sourceHash = 'a'.repeat(64);
  const version = { sourceHash, entry: 'main.ts', createdAtTick: 1 };
  const project = { entry: 'main.ts', files: { 'main.ts': 'export const build = 1;' } };
  const history = { activeSourceHash: null, versions: [version] };
  const state = { script: { sourceHash }, economy: { tech: { logistics: 1 } } };
  const requests = [];
  const authority = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : null;
    const auth = req.headers.authorization;
    requests.push([req.method, req.url, body, auth]);
    res.setHeader('Content-Type', 'application/json');
    if (req.url === `${root}/join`) {
      res.end(JSON.stringify({ seasonId, playerId: 'p1', token: 'PRIVATE' }));
    } else if (req.url === `${root}/scripts/versions`) {
      res.end(JSON.stringify(history));
    } else if (req.url === `${root}/scripts/versions/${sourceHash}`) {
      res.end(JSON.stringify({ version, project }));
    } else if (req.url === `${root}/plan` || body?.sourceHash === sourceHash) {
      res.end(JSON.stringify(state));
    } else {
      res.writeHead(404).end(JSON.stringify({ error: auth }));
    }
  });
  await new Promise(resolve => authority.listen(0, '127.0.0.1', resolve));
  t.after(() => authority.close());
  const { client, stderr } = await connect(`http://127.0.0.1:${authority.address().port}`);
  t.after(() => client.close());
  const { handle } = await call(client, 'Season.join', { seasonId });
  for (const study of ['logistics', 'construction', 'catalog', 'combat', 'chant', null]) {
    const plan = { study, preset: 'gather', target: 'pcg:3:0' };
    assert.deepEqual(await call(client, 'Season.plan', { handle, ...plan }), state);
    assert.deepEqual(requests.at(-1), ['POST', `${root}/plan`, plan, 'Bearer PRIVATE']);
  }
  assert.deepEqual(await call(client, 'Season.versions', { handle }), history);
  assert.deepEqual(await call(client, 'Season.version', { handle, sourceHash }), { version, project });
  assert.deepEqual(await call(client, 'Season.rollback', { handle, sourceHash }), state);
  assert.deepEqual(requests.slice(-3), [
    ['GET', `${root}/scripts/versions`, null, 'Bearer PRIVATE'],
    ['GET', `${root}/scripts/versions/${sourceHash}`, null, 'Bearer PRIVATE'],
    ['POST', `${root}/scripts/rollback`, { sourceHash }, 'Bearer PRIVATE'],
  ]);
  for (const name of ['Season.version', 'Season.rollback']) {
    const result = await client.callTool({ name, arguments: { handle, sourceHash: 'b'.repeat(64) } });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /HTTP 404/);
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE|Bearer/);
  }
  const count = requests.length;
  for (const [name, args] of [
    ['Season.plan', { handle, preset: 'gather', study: 'unknown' }],
    ['Season.version', { handle, sourceHash: '..' }],
    ['Season.rollback', { handle }],
    ['Season.versions', { handle: 'unknown' }],
  ]) {
    assert.equal((await client.callTool({ name, arguments: args })).isError, true);
  }
  assert.equal(requests.length, count);
  assert.doesNotMatch(stderr(), /PRIVATE/);
});
