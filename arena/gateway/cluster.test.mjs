import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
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
    const metrics = createServer();
    const g = gateway(nodes, undefined, metrics);
    t.after(async () => {
      g.close();
      metrics.close();
      await Promise.all(servers.map(s => s.stop()));
      await rm(root, { recursive:true, force:true });
    });
    async function start(n) {
      const url = nodes.get(String(n));
      const child = await authority(binary, join(root, String(n)), n, 2, { port: url && new URL(url).port });
      servers.push(child);
      if (url) assert.equal(child.url, url);
      else nodes.set(String(n), child.url);
      return child;
    }
    const first = await start(1);
    await start(2);
    g.listen(0, "127.0.0.1");
    await once(g, "listening");
    metrics.listen(0, "127.0.0.1");
    await once(metrics, "listening");
    async function sample(firstUp, since) {
      // No player or readiness reads while waiting for the metrics-only refresh.
      for (;;) {
        const r = await fetch(`http://127.0.0.1:${metrics.address().port}/metrics`);
        assert.equal(r.status, 200);
        const text = await r.text();
        assert.match(text, /arena_gateway_shard_available\{shard="2"\} 1\n/);
        const ms = Math.round(performance.now() - since);
        if (text.includes(`arena_gateway_shard_available{shard="1"} ${firstUp}\n`)) {
          t.diagnostic(`shard 1=${firstUp}, shard 2=1 after ${ms} ms`);
          return;
        }
        assert.ok(ms < 15000, "stale metrics");
        await wait(250);
      }
    }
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
    await sample(1, performance.now());
    await first.stop();
    await sample(0, performance.now());
    assert.deepEqual((await request()).shards, { available:1, total:2 });
    // Record actual upstream attempts, including a failed connection, not just status codes.
    const writes = [];
    const send = globalThis.fetch;
    t.mock.method(globalThis, "fetch", (url, opts) => {
      if (opts?.method === "POST") {
        const { origin, pathname } = new URL(url);
        for (const [shard, target] of nodes) {
          if (origin === target) writes.push([shard, pathname]);
        }
      }
      return send(url, opts);
    });
    await request(a + "/join", null, {}, 503);
    await request(a + "/plan", seat.token, { preset:"defend" }, 503);
    assert.equal((await request(b + "/state", other.token)).season.players, 1);
    const working = await request(b + "/plan", other.token, { preset:"defend" });
    assert.equal(working.player.plan.preset, "defend");
    assert.deepEqual(writes, [["1", `/api/seasons${a}/join`], ["1", `/api/seasons${a}/plan`],
      ["2", `/api/seasons${b}/plan`]]);
    await start(1);
    await sample(1, performance.now());
    const recovered = await request(a + "/state", seat.token);
    assert.equal(recovered.player.plan.preset, "expand");
    assert.equal((await request()).shards.available, 2);
  });
