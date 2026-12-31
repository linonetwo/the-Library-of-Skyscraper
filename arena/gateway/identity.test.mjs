import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { authority } from "./authority.mjs";
import { identityFromEnv } from "./identity.mjs";
import { gateway } from "./server.mjs";

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${server.address().port}`;
}

test("anonymous and signed directories cannot substitute for each other", async t => {
  const anonymous = createServer((req, res) => {
    assert.equal(req.url, "/api/seasons");
    res.end(JSON.stringify({ seasons: [{ id: "test-0" }], nextOpen: 120 }));
  });
  const nodes = new Map([["0", await listen(anonymous)]]);
  const standard = gateway(nodes);
  const edge = gateway(nodes, {
    edgeKey: randomBytes(32).toString("base64url"), resolveSubject: () => "local:test",
  });
  t.after(() => [standard, edge, anonymous].forEach(server => server.close()));
  const legacy = await fetch(`${await listen(standard)}/api/seasons`).then(r => r.json());
  assert.equal(legacy.joinMode, undefined);
  assert.equal(legacy.seasons.length, 1);
  const root = `${await listen(edge)}/api/seasons`;
  assert.equal((await fetch(root)).status, 503);
  assert.equal((await fetch(`${root}/test-0/join`, { method: "POST" })).status, 503);
});

const binary = process.env.ARENA_TEST_AUTHORITY;
test("a second device reclaims a full seat after gateway and authority restarts",
  { skip: !binary }, async t => {
    const data = await mkdtemp(join(tmpdir(), "arena-identity-"));
    const edgeKey = randomBytes(32).toString("base64url");
    const seatKey = randomBytes(32).toString("base64url");
    const auth = createServer((req, res) => {
      assert.equal(req.url, "/session");
      assert.equal(req.headers["x-arena-account"], undefined);
      const subject = new Map([["dev=a","local:1"], ["dev=b","local:1"], ["dev=c","local:2"]])
        .get(req.headers.cookie);
      if (!subject) res.statusCode = 401;
      res.end(JSON.stringify({ subject }));
    });
    const origin = await listen(auth);
    let node, proxy, root;
    t.after(async () => {
      proxy?.close();
      auth.close();
      await node?.stop();
      await rm(data, {recursive:true, force:true});
    });
    const start = () => authority(binary, data, 7, 1, { edgeKey, seatKey });
    node = await start();
    const nodes = new Map([["7", node.url]]);
    async function restartGateway() {
      proxy?.close();
      proxy = gateway(nodes, identityFromEnv({
        ARENA_GATEWAY_AUTH_URL: `${origin}/session`, ARENA_SEASON_EDGE_KEY: edgeKey,
      }));
      root = `${await listen(proxy)}/api/seasons`;
    }
    await restartGateway();
    const list = await fetch(root).then(r => r.json());
    assert.equal(list.joinMode, "edge");
    const id = list.seasons[0].id;
    const enter = (device, from = origin) => fetch(`${root}/${id}/join`, {
      method:"POST", headers:{ origin:from, cookie:`dev=${device}`, "x-arena-account":"spoof" },
    });
    assert.equal((await enter("unknown")).status, 401);
    assert.equal((await enter("a", "https://other.invalid")).status, 401);
    const first = await enter("a").then(r => r.json());
    assert.equal(first.playerId, "p1");
    const full = await fetch(root).then(r => r.json());
    assert.equal(full.seasons.find(s => s.id === id).admission, "full");
    assert.equal((await enter("c")).status, 409);
    await restartGateway();
    assert.deepEqual(await enter("b").then(r => r.json()), first);
    await node.stop();
    node = await start();
    nodes.set("7", node.url);
    const recovered = await enter("b").then(r => r.json());
    assert.deepEqual(recovered, first);
    const state = await fetch(`${root}/${id}/state`, {
      headers: { authorization: `Bearer ${recovered.token}` },
    }).then(r => r.json());
    assert.equal(state.season.players, 1);
  });
