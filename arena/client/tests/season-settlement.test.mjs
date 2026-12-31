import { test } from "node:test";
import assert from "node:assert/strict";
import { settlement } from "../src/season/reports/settlement.ts";

const id = "test-7-0";
const proof = {
  seasonId: id,
  playerId: "p1",
  receiptId: "receipt",
  breakdown: { combat: 0, deliveries: 1, control: 0 },
};

test("personal read and explicit claim use the same shard, without any seat or body", async (t) => {
  const methods = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, `/api/seasons/${id}/settlement`);
    assert.equal(init.credentials, "same-origin");
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    assert.equal(init.headers, undefined);
    assert.equal(init.body, undefined);
    methods.push(init.method);
    return Response.json({
      ...proof,
      state: init.method === "GET" ? "pending" : "claimed",
    });
  });
  assert.equal((await settlement(id, "GET", "p1")).state, "pending");
  assert.deepEqual(methods, ["GET"]);
  assert.equal((await settlement(id, "POST", "p1")).state, "claimed");
  assert.deepEqual(methods, ["GET", "POST"]);
});

test("reject invalid input, unrelated receipts and unknown outcomes without replay", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ ...proof, state: "blocked" }),
  );
  await assert.rejects(settlement(`${id}?account=x`, "GET"), /完整场次/);
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(settlement("test-8-0", "GET"), /重新查询/);
  await assert.rejects(settlement(id, "GET", "p2"), /账号与此席位不符/);
  assert.equal((await settlement(id, "GET")).state, "blocked");
  fetch.mock.mockImplementation(async () => {
    throw Error("timeout");
  });
  await assert.rejects(settlement(id, "POST"), /重新查询/);
  assert.equal(fetch.mock.callCount(), 4);
});
