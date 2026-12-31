import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { authority } from "./authority.mjs";
import { identityFromEnv } from "./identity.mjs";
import { gateway } from "./server.mjs";

const key = () => randomBytes(32).toString("base64url");

async function listen(t, server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

async function portal(t, nodes, edgeKey) {
  let proxy;
  const origin = await listen(t, createServer((req, res) => {
    if (req.url !== "/session") return proxy.emit("request", req, res);
    assert.equal(req.headers.authorization, undefined);
    assert.equal(req.headers["x-arena-account"], undefined);
    assert.equal(req.headers["if-match"], undefined);
    const subject = {
      "dev=a": "local:1", "dev=b": "local:1", "dev=c": "local:2", "dev=d": "local:3",
    }[req.headers.cookie];
    if (!subject) return res.writeHead(401).end();
    res.end(JSON.stringify({ subject }));
  }));
  proxy = gateway(nodes, identityFromEnv({
    ARENA_GATEWAY_AUTH_URL: `${origin}/session`, ARENA_SEASON_EDGE_KEY: edgeKey,
  }));
  return origin;
}

test("settlement signs only an authenticated read or claim, never incoming assertions", async t => {
  const edgeKey = key();
  const seen = [];
  let joinMode;
  const upstream = await listen(t, createServer((req, res) => {
    if (req.url === "/api/seasons") return res.end(JSON.stringify({ joinMode, seasons: [] }));
    seen.push(req.headers);
    res.end("{}");
  }));
  const nodes = new Map([["1", upstream]]);
  const origin = await portal(t, nodes, edgeKey);
  const path = "/api/seasons/test-1-0/settlement";
  const request = (method, headers) => fetch(origin + path, { method, headers });
  const forged = { authorization: "Bearer stolen", "x-arena-account": "victim",
    "x-arena-timestamp": "1", "x-arena-signature": "fake" };
  const tag = '"receipt.evidence"';
  const browser = { ...forged, cookie: "dev=a", "sec-fetch-site": "same-origin", "if-match": tag };
  assert.equal((await request("GET", { ...forged, origin })).status, 401);
  assert.equal((await request("GET", { ...browser, origin: "https://other.invalid" })).status, 401);
  assert.equal((await request("GET", { ...browser, "sec-fetch-site": "same-site" })).status, 401);
  assert.equal((await request("POST", browser)).status, 401);
  assert.equal((await fetch(origin + path + "?account=victim", { headers: browser })).status, 400);
  const anonymous = await listen(t, gateway(nodes));
  assert.equal((await fetch(anonymous + path, { headers: forged })).status, 401);
  // A replacement node may answer health checks but not support edge identity.
  assert.equal((await request("GET", browser)).status, 503);
  assert.equal(seen.length, 0);
  joinMode = "edge";
  for (const method of ["GET", "POST"]) {
    const response = await request(method, method === "GET" ? browser : { ...browser, origin });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const headers = seen.shift();
    assert.equal(headers.cookie, undefined);
    assert.equal(headers.authorization, undefined);
    assert.equal(headers["if-match"], method === "POST" ? tag : undefined);
    assert.equal(headers["x-arena-account"], "local:1");
    const payload = ["arena-season-settlement-v1", method, path, headers["x-arena-timestamp"], "local:1"].join("\n");
    assert.equal(headers["x-arena-signature"],
      createHmac("sha256", Buffer.from(edgeKey, "base64url")).update(payload).digest("base64url"));
  }
  assert.equal((await request("POST", { ...browser, origin, "if-match": "" })).status, 200);
  assert.equal(seen.shift()["if-match"], "");
  const join = await fetch(origin + "/api/seasons/test-1-0/join", {
    method: "POST", headers: { ...browser, origin },
  });
  assert.equal(join.status, 200);
  assert.equal(seen.shift()["if-match"], undefined);
});

// Move only an isolated test checkpoint to the last turn of an expired season.
// The Rust authority plays the final tick and seals the results itself.
async function pastSeason(data, shard, seatKey, seasonId, players) {
  const dir = join(data, shard, "seasons", `test-${shard}`);
  const game = JSON.parse(await readFile(join(dir, `${seasonId}.json`), "utf8"));
  const id = `test-${shard}-0`;
  Object.assign(game.world.season, { id, opensAt: 0, endsAt: 600 });
  game.world.tick = 599;
  game.world.tickets = {};
  for (const [subject, { playerId }] of Object.entries(players)) {
    const token = createHmac("sha256", Buffer.from(seatKey, "base64url"))
      .update(`arena-season-seat-v1\n${id}\n${subject}`).digest("base64url");
    game.world.tickets[createHash("sha256").update(token).digest("hex")] = playerId;
  }
  await writeFile(join(dir, `${id}.json`), JSON.stringify(game), { flag: "wx" });
  return id;
}

const binary = process.env.ARENA_TEST_AUTHORITY;
test("archived claims reject a changed account or evidence and survive restarts across devices",
  { skip: !binary }, async t => {
    const data = await mkdtemp(join(tmpdir(), "arena-settlement-"));
    const edgeKey = key();
    const nodes = new Map(), processes = new Map();
    const seats = new Map([["1", key()], ["2", key()]]);
    async function start(shard) {
      const node = await authority(binary, join(data, shard), shard, 2, { edgeKey, seatKey: seats.get(shard) });
      processes.set(shard, node);
      nodes.set(shard, node.url);
    }
    async function stop(shard) {
      await processes.get(shard).stop();
      processes.delete(shard);
    }
    t.after(async () => {
      await Promise.all([...processes.keys()].map(stop));
      await rm(data, { recursive: true, force: true });
    });
    await Promise.all([...seats.keys()].map(start));
    let origin = await portal(t, nodes, edgeKey);
    const directory = () => fetch(`${origin}/api/seasons`).then(r => r.json());
    async function call(id, device, method, status = 200, action = "settlement", ifMatch) {
      const headers = { origin, cookie: `dev=${device}`, "x-arena-account": "local:1" };
      if (ifMatch !== undefined) headers["if-match"] = ifMatch;
      const r = await fetch(`${origin}/api/seasons/${id}/${action}`, {
        method, headers,
      });
      assert.equal(r.status, status);
      return r.json();
    }
    const { seasons } = await directory();
    const [a, b] = await Promise.all([...seats].map(async ([shard, seatKey]) => {
      const { id } = seasons.find(s => s.id.startsWith(`test-${shard}-`));
      const players = {
        "local:1": await call(id, "a", "POST", 200, "join"),
        "local:2": await call(id, "c", "POST", 200, "join"),
      };
      await call(id, "b", "GET", 409);
      await stop(shard);
      const past = await pastSeason(data, shard, seatKey, id, players);
      await start(shard);
      return past;
    }));
    for (const id of [a, b]) {
      await assertSettlement(id);
      await call(id, "d", "GET", 404);
      await call(id, "d", "POST", 404);
    }
    const tag = receipt => `"${receipt.receiptId}.${receipt.evidenceId}"`;
    const claim = (device, condition, status = 200) =>
      call(a, device, "POST", status, "settlement", condition);
    const shown = await call(a, "a", "GET");
    const peer = await call(a, "c", "GET");
    assert.notEqual(peer.playerId, shown.playerId);
    assert.equal(peer.state, "pending");
    // The session changed between the last read and the click. Neither
    // account may be claimed, even when both played this exact season.
    await claim("c", tag(shown), 412);
    await claim("a", tag({ ...shown, evidenceId: peer.evidenceId }), 412);
    assert.deepEqual(await call(a, "a", "GET"), shown);
    assert.deepEqual(await call(a, "c", "GET"), peer);
    const [first, same, other] = await Promise.all([
      claim("a", tag(shown)), claim("b", tag(shown)), call(b, "a", "POST"),
    ]);
    assert.equal(first.state, "claimed");
    assert.deepEqual(same, first);
    assert.notEqual(first.receiptId, other.receiptId);
    await stop("1");
    await call(a, "b", "POST", 503);
    assert.deepEqual(await call(b, "b", "GET"), other);
    await stop("2");
    await call(b, "b", "GET", 503);
    await Promise.all([...seats.keys()].map(start));
    origin = await portal(t, nodes, edgeKey);
    assert.ok((await directory()).seasons.every(s => s.id !== a && s.id !== b));
    assert.deepEqual(await claim("b", tag(shown)), first);
    await claim("c", tag(shown), 412);
    assert.deepEqual(await call(a, "c", "GET"), peer);
    const peerClaim = await claim("c", tag(peer));
    assert.equal(peerClaim.state, "claimed");
    assert.equal(peerClaim.receiptId, peer.receiptId);
    for (const receipt of [first, other]) {
      for (const method of ["GET", "POST"]) {
        assert.deepEqual(await call(receipt.seasonId, "b", method), receipt);
        await call(receipt.seasonId, "d", method, 404);
      }
    }

    async function assertSettlement(id) {
      for (let i = 0; i < 50; i++) {
        const r = await fetch(`${origin}/api/seasons/${id}/settlement`, { headers: { origin, cookie: "dev=a" } });
        if (r.status === 409) { await delay(100); continue; }
        assert.equal(r.status, 200);
        const preview = await r.json();
        assert.equal(preview.throughTick, 600);
        assert.equal(preview.state, "pending");
        return;
      }
      assert.fail("authority did not seal the fixture");
    }
  });
