import { test } from "node:test";
import assert from "node:assert/strict";
import {
  claimSettlement,
  readSettlement,
} from "../src/season/reports/settlement.ts";

const id = "test-7-0";
const proof = {
  seasonId: id,
  playerId: "p1",
  receiptId: "receipt",
  evidenceId: "evidence",
  state: "pending",
  breakdown: { combat: 0, deliveries: 1, control: 0 },
};

test("recheck the displayed receipt, then condition the write on that exact seat", async (t) => {
  const methods = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, `/api/seasons/${id}/settlement`);
    assert.equal(init.credentials, "same-origin");
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    if (init.method === "POST") {
      assert.deepEqual(init.headers, { "Content-Type": "application/json" });
      assert.deepEqual(JSON.parse(init.body), { expectedPlayerId: "p1" });
    } else {
      assert.equal(init.headers, undefined);
      assert.equal(init.body, undefined);
    }
    methods.push(init.method);
    return Response.json({
      ...proof,
      state: init.method === "GET" ? "pending" : "claimed",
    });
  });
  const shown = await readSettlement(id, "p1");
  assert.equal(shown.state, "pending");
  assert.deepEqual(methods, ["GET"]);
  assert.equal((await claimSettlement(shown)).state, "claimed");
  assert.deepEqual(methods, ["GET", "GET", "POST"]);
});

test("switching account before the click or changing evidence never sends POST", async (t) => {
  let current = proof;
  const methods = [];
  t.mock.method(globalThis, "fetch", async (_, init) => {
    methods.push(init.method);
    return Response.json(current);
  });
  await assert.rejects(readSettlement(`${id}?account=x`), /完整场次/);
  await assert.rejects(claimSettlement({ ...proof, state: "claimed" }));
  assert.deepEqual(methods, []);
  const shown = await readSettlement(id);
  for (const change of [
    { playerId: "p2" },
    { receiptId: "other" },
    { evidenceId: "other" },
    { seasonId: "test-8-0" },
    { state: "claimed" },
    { state: "blocked" },
    { evidenceId: undefined },
  ]) {
    current = { ...proof, ...change };
    await assert.rejects(claimSettlement(shown), /重新查询/);
  }
  assert.ok(methods.every((m) => m === "GET"));
});

test("account changes between GET and POST: never retarget or retry without a condition", async (t) => {
  const writes = [];
  let response;
  t.mock.method(globalThis, "fetch", async (_, init) => {
    if (init.method === "GET") return Response.json(proof);
    writes.push(JSON.parse(init.body));
    if (!response) throw Error("timeout");
    return new Response(null, { status: response });
  });
  for (const [status, error] of [
    [412, /席位不符/],
    [400, /暂不能领取/],
    [0, /重新查询/],
  ]) {
    response = status;
    await assert.rejects(claimSettlement(proof), error);
  }
  assert.deepEqual(writes, Array(3).fill({ expectedPlayerId: "p1" }));
});
