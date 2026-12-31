import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { call, connect } from './mcp-client.mjs';

test('Season.preview returns both sides of a single private trial without publishing', async t => {
  const seasonId = 'test-120';
  const root = `/api/seasons/${seasonId}`;
  const requests = [];
  const active = { preset: 'expand', orders: { 'p1-scout': { type: 'study', target: ['pcg:4:1', 'chant'] } } };
  const draft = { sourceHash: 'draft', error: 'runtime failure', memoryBytes: 2 };
  const authority = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw && JSON.parse(raw);
    requests.push([req.method, req.url, req.headers.authorization, body]);
    if (req.url === `${root}/join`) {
      res.end(JSON.stringify({ seasonId, playerId: 'p1', token: 'PRIVATE' }));
    } else if (body.entry === 'bad.ts') {
      res.writeHead(422).end(JSON.stringify({ diagnostics: [{ message: req.headers.authorization }] }));
    } else {
      res.end(JSON.stringify({ tick: 42, active, draft }));
    }
  });
  await new Promise(resolve => authority.listen(0, '127.0.0.1', resolve));
  t.after(() => authority.close());
  const { client, stderr } = await connect(`http://127.0.0.1:${authority.address().port}`);
  t.after(() => client.close());
  const { handle } = await call(client, 'Season.join', { seasonId });
  const files = { 'main.ts': 'export function decide() {}', 'lib.ts': 'export const n = 1;' };
  for (const entry of [undefined, 'lib.ts']) {
    assert.deepEqual(await call(client, 'Season.preview', { handle, files, entry }), { tick: 42, active, draft });
  }
  const failed = await client.callTool({ name: 'Season.preview', arguments: { handle, files, entry: 'bad.ts' } });
  assert.equal(failed.isError, true);
  assert.match(failed.content[0].text, /HTTP 422/);
  assert.doesNotMatch(JSON.stringify(failed) + stderr(), /PRIVATE|Bearer/);
  for (const args of [{ handle: 'missing', files }, { handle, files: { 'x.ts': 1 } }]) {
    assert.equal((await client.callTool({ name: 'Season.preview', arguments: args })).isError, true);
  }
  assert.deepEqual(requests.slice(1), ['main.ts', 'lib.ts', 'bad.ts'].map(entry =>
    ['POST', `${root}/scripts/preview`, 'Bearer PRIVATE', { files, entry }]));
});
