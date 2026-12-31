import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { gateway } from "../gateway/server.mjs";

async function listen(t, server) {
  t.after(() => server.close());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${server.address().port}`;
}

test("private scrapes coalesce, but readiness never uses cached health", async t => {
  let probes = 0, up = true;
  const node = await listen(t, createServer((req, res) => {
    assert.equal(req.method, "GET");
    assert.equal(req.url, "/api/seasons");
    assert.equal(req.headers.authorization, undefined);
    probes++;
    if (!up) return res.writeHead(503).end("private failure");
    res.end(JSON.stringify({ seasons: [{ id: "test-7-123" }], nextOpen: 120 }));
  }));
  const logs = [];
  t.mock.method(console, "error", line => logs.push(JSON.parse(line)));
  const metrics = createServer();
  const entry = await listen(t, gateway(new Map([["7", node]]), undefined, metrics));
  const url = `${await listen(t, metrics)}/metrics`;
  const scrape = () => fetch(url, { headers: { authorization: "private" } }).then(r => r.text());
  assert.equal((await fetch(`${entry}/metrics`)).status, 404);
  assert.equal((await fetch(url, { method: "POST" })).status, 404);
  assert.equal((await fetch(`${url}/other`)).status, 404);
  assert.equal(probes, 0);
  const copies = await Promise.all(Array.from({ length: 10 }, scrape));
  assert.equal(new Set(copies).size, 1);
  assert.match(copies[0], /arena_gateway_directory_timestamp_seconds \d+\n/);
  assert.match(copies[0], /arena_gateway_shard_available\{shard="7"\} 1\n/);
  assert.doesNotMatch(copies[0], /private|test-7|127\.0\.0/);
  up = false;
  assert.equal(await scrape(), copies[0]);
  assert.equal(probes, 1);
  const ready = await fetch(`${entry}/readyz`);
  assert.equal(ready.status, 503);
  assert.deepEqual(await ready.json(), { available: 0, total: 1 });
  assert.match(await scrape(), /arena_gateway_shard_available\{shard="7"\} 0\n/);
  await fetch(`${entry}/readyz`);
  up = true;
  assert.equal((await fetch(`${entry}/readyz`)).status, 200);
  assert.deepEqual(logs.map(e => e.reason), ["http", "recovered"]);
  assert.doesNotMatch(JSON.stringify(logs), /private|127\.0\.0/);
});

test("wrong node, mode, invalid response and timeout are distinct from an empty directory", async t => {
  const logs = [];
  t.mock.method(console, "error", line => logs.push(JSON.parse(line)));
  const nodes = new Map();
  for (const [shard, body] of [
    ["1", '{"seasons":[{"id":"test-2-1"}]}'],
    ["2", '{"seasons":[],"joinMode":"edge"}'],
    ["3", "private malformed reply"],
    ["4", null],
    ["5", '{"seasons":[],"nextOpen":120}'],
  ]) {
    nodes.set(shard, await listen(t, createServer((req, res) => {
      if (body !== null) res.end(body);
    })));
  }
  const metrics = createServer();
  const entry = await listen(t, gateway(nodes, undefined, metrics));
  const ready = await fetch(`${entry}/readyz`);
  assert.equal(ready.status, 200);
  assert.deepEqual(await ready.json(), { available: 1, total: 5 });
  const text = await fetch(`${await listen(t, metrics)}/metrics`).then(r => r.text());
  assert.equal(text.match(/arena_gateway_shard_available\{shard="[1-4]"\} 0/g).length, 4);
  assert.match(text, /arena_gateway_shard_available\{shard="5"\} 1\n/);
  assert.deepEqual(logs.map(e => [e.shard, e.reason]), [
    ["1", "shard"], ["2", "mode"], ["3", "format"], ["4", "timeout"],
  ]);
  assert.doesNotMatch(JSON.stringify(logs), /private|127\.0\.0/);
});
