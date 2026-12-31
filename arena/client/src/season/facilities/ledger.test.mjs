import test from "node:test";
import assert from "node:assert/strict";
import { hasFacilities, ledger } from "./ledger.ts";

const base = {
  tick: 9,
  roomId: "pcg:3:0",
  ownerBefore: "p1",
  towerBefore: 0,
  towerAfter: 0,
  spentMaterials: 0,
};

test("one frame can contain both a loss and a rebuild; preserve queue order", () => {
  const frame = {
    tick: 9,
    facilityReceipts: [
      { ...base, action: "siege", towerBefore: 15 },
      { ...base, action: "claim", ownerAfter: "p2" },
      { ...base, action: "build", ownerBefore: "p2", towerAfter: 100, spentMaterials: 20 },
    ],
  };
  assert.ok(hasFacilities(frame));
  const { rows } = ledger(frame, "p2");
  assert.deepEqual(rows.map(r => r.label), [
    "敌塔已拆，尚未接管", "接管敌方控制点", "建成防御塔",
  ]);
  assert.deepEqual(rows.map(r => r.spent), [0, 0, 20]);
  const lost = ledger({ tick: 9, facilityReceipts: [{ ...base, action: "claim" }] }, "p1");
  assert.equal(lost.rows[0].label, "失去控制");
  assert.equal(lost.rows[0].actorId, undefined);
});

test("old frames, capped repair and omitted income are not score deductions", () => {
  assert.equal(hasFacilities({ tick: 8 }), false);
  assert.deepEqual(ledger({ tick: 8 }, "p1"), { rows: [], omitted: 0 });
  const frame = {
    tick: 9,
    incomeSkipsOmitted: 7,
    facilityReceipts: [
      { ...base, action: "repair", towerBefore: 90, towerAfter: 100, spentMaterials: 2 },
      { ...base, action: "incomeSkipped", reason: "contested" },
    ],
  };
  const { rows, omitted } = ledger(frame, "p1");
  assert.equal(rows[0].hp, "塔耐久 90 → 100");
  assert.equal(rows[0].spent, 2);
  assert.equal(rows[1].label, "仍有争夺，本次无收益");
  assert.equal(rows[1].spent, 0);
  assert.equal(omitted, 7);
});
