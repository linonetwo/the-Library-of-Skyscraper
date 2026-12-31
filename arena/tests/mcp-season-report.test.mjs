import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { call, connect } from './mcp-client.mjs';

test('Season.timeline pages and Season.report survive live endpoint loss with the original seat', async t => {
  const seasonId = 'test-120';
  const root = `/api/seasons/${seasonId}`;
  const requests = [];
  let archived = false;
  let seats = 0;
  const page = { seasonId, playerId: 'p1', tick: 43, joinedAtTick: 37,
    gaps: [{ fromTick: 37, toTick: 40 }], nextBeforeTick: 42, frames: [{ tick: 42 }] };
  const authority = createServer((req, res) => {
    const auth = req.headers.authorization;
    requests.push([req.method, req.url, auth]);
    res.setHeader('Content-Type', 'application/json');
    if (!archived && req.url === `${root}/join`) {
      seats++;
      res.end(JSON.stringify({ seasonId, playerId: `p${seats}`, token: `PRIVATE_${seats}` }));
    } else if (req.url === `${root}/report`) {
      const playerId = auth === 'Bearer PRIVATE_1' ? 'p1' : 'p2';
      res.end(JSON.stringify({ playerId, season: { id: seasonId, phase: archived ? 'settled' : 'opening' },
        breakdown: { deliveries: 5 }, closedPhases: [], standings: [] }));
    } else if (!archived && req.url.startsWith(`${root}/timeline`)) {
      res.end(JSON.stringify(page));
    } else {
      res.writeHead(404).end(JSON.stringify({ error: auth }));
    }
  });
  await new Promise(resolve => authority.listen(0, '127.0.0.1', resolve));
  t.after(() => authority.close());
  const { client, stderr } = await connect(`http://127.0.0.1:${authority.address().port}`);
  t.after(() => client.close());
  const { handle } = await call(client, 'Season.join', { seasonId });
  const other = await call(client, 'Season.join', { seasonId });
  const first = await call(client, 'Season.timeline', { handle });
  assert.deepEqual(first, page);
  await call(client, 'Season.timeline', { handle, beforeTick: first.nextBeforeTick, limit: 24 });
  await call(client, 'Season.timeline', { handle, beforeTick: 0 });
  await call(client, 'Season.timeline', { handle, limit: 1 });
  assert.deepEqual(requests.slice(2), ['', '?beforeTick=42&limit=24', '?beforeTick=0', '?limit=1']
    .map(query => ['GET', `${root}/timeline${query}`, 'Bearer PRIVATE_1']));
  const count = requests.length;
  for (const invalid of [{ limit: 0 }, { limit: 25 }, { limit: 1.5 }, { beforeTick: -1 },
    { beforeTick: 1.5 }, { beforeTick: Number.MAX_SAFE_INTEGER + 1 }]) {
    const result = await client.callTool({ name: 'Season.timeline', arguments: { handle, ...invalid } });
    assert.equal(result.isError, true);
  }
  assert.equal(requests.length, count);
  const live = await call(client, 'Season.report', { handle });
  assert.equal(live.season.phase, 'opening');
  archived = true;
  for (const name of ['Season.state', 'Season.timeline']) {
    const result = await client.callTool({ name, arguments: { handle } });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /HTTP 404/);
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE|Bearer/);
  }
  const before = requests.length;
  const final = await call(client, 'Season.report', { handle });
  assert.deepEqual(final, { ...live, playerId: 'p1', season: { id: seasonId, phase: 'settled' } });
  assert.equal((await call(client, 'Season.report', { handle: other.handle })).playerId, 'p2');
  assert.deepEqual(requests.slice(before), [
    ['GET', `${root}/report`, 'Bearer PRIVATE_1'],
    ['GET', `${root}/report`, 'Bearer PRIVATE_2'],
  ]);
  assert.doesNotMatch(stderr(), /PRIVATE/);
});
