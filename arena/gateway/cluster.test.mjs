import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gateway } from "./server.mjs";
import { authority } from "./authority.mjs";
import { shardFor } from "./directory.mjs";

test("legacy and sharded IDs choose exactly one authority", () => {
  assert.equal(shardFor("short-1798704000"), "0");
  assert.equal(shardFor("official-13-1798704000"), "13");
  assert.equal(shardFor("test-7-100"), "7");
  assert.equal(shardFor("test-7-100-secret"), null);
});

const binary = process.env.ARENA_TEST_AUTHORITY;
test("a second authority stays playable across peer loss and recovery",
  { skip: !binary }, async t => {
    const root = await mkdtemp(join(tmpdir(), "arena-shards-"));
    const nodes = new Map();
    const servers = [];
    const g = gateway(nodes);
    t.after(async () => {
      g.close();
      await Promise.all(servers.map(s => s.stop()));
      await rm(root, { recursive:true, force:true });
    });
    async function start(n) {
      const child = await authority(binary, join(root, String(n)), n, 2);
      servers.push(child);
      nodes.set(String(n), child.url);
      return child;
    }
    const first = await start(1);
    await start(2);
    g.listen(0, "127.0.0.1");
    await once(g, "listening");
    async function request(path = "", token, data, status = 200) {
      const headers = { "content-type":"application/json" };
      if (token) headers.authorization = `Bearer ${token}`;
      const r = await fetch(`http://127.0.0.1:${g.address().port}/api/seasons${path}`, {
        method:data ? "POST" : "GET", headers,
        body:data && JSON.stringify(data),
      });
      assert.equal(r.status, status);
      return r.json();
    }
    const list = await request();
    assert.deepEqual(list.shards, { available:2, total:2 });
    const id = shard => "/" + list.seasons.find(s => shardFor(s.id) === shard).id;
    const a = id("1"), b = id("2");
    const seat = await request(a + "/join", null, {});
    const other = await request(b + "/join", null, {});
    assert.equal(seat.playerId, other.playerId);
    await request(b + "/state", seat.token, null, 401);
    await request(a + "/plan", seat.token, { preset:"expand" });
    await first.stop();
    assert.deepEqual((await request()).shards, { available:1, total:2 });
    await request(a + "/join", null, {}, 503);
    assert.equal((await request(b + "/state", other.token)).season.players, 1);
    const working = await request(b + "/plan", other.token, { preset:"defend" });
    assert.equal(working.player.plan.preset, "defend");
    await start(1);
    const recovered = await request(a + "/state", seat.token);
    assert.equal(recovered.player.plan.preset, "expand");
    assert.equal((await request()).shards.available, 2);
  });
