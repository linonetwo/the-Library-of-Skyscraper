import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { call, connect } from './mcp-client.mjs';

test('Season.hall encodes signed room IDs and rechecks seat visibility on every read', async t => {
  const seasonId = 'test-120', roomId = 'pcg:-4:0';
  const hall = { roomId, tick: 8, version: 'atrium-v1', layoutId: 'layout',
    floors: [{ floor: 0 }], furniture: [{ kind: 'Lamp', lit: true }], actors: [] };
  const reads = [];
  const authority = createServer((req, res) => {
    if (req.url === `/api/seasons/${seasonId}/join`) {
      return res.end(JSON.stringify({ seasonId, playerId: 'p1', token: 'PRIVATE' }));
    }
    reads.push([req.method, req.url, req.headers.authorization]);
    if (reads.length === 1) return res.end(JSON.stringify(hall));
    res.writeHead(reads.length === 2 ? 404 : 401).end(JSON.stringify({ error: req.headers.authorization }));
  });
  await new Promise(resolve => authority.listen(0, '127.0.0.1', resolve));
  t.after(() => authority.close());
  const { client, stderr } = await connect(`http://127.0.0.1:${authority.address().port}`);
  t.after(() => client.close());
  const { handle } = await call(client, 'Season.join', { seasonId });
  assert.deepEqual(await call(client, 'Season.hall', { handle, roomId }), hall);
  for (const status of [404, 401]) {
    const result = await client.callTool({ name: 'Season.hall', arguments: { handle, roomId } });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, new RegExp(`HTTP ${status}`));
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE|Bearer|layout/);
  }
  for (const args of [{ roomId }, { handle: 'unknown', roomId }, { handle, roomId: '..' }]) {
    assert.equal((await client.callTool({ name: 'Season.hall', arguments: args })).isError, true);
  }
  assert.deepEqual(reads, Array(3).fill(['GET', `/api/seasons/${seasonId}/rooms/pcg%3A-4%3A0/hall`, 'Bearer PRIVATE']));
  assert.doesNotMatch(stderr(), /PRIVATE/);
});
