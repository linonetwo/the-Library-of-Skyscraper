import assert from "node:assert/strict";
import test from "node:test";
import { eventGroups } from "../src/season/reports/eventGroups.ts";

test("only adjacent identical deliveries fold, preserving every original newest first", () => {
  const events = [
    ["deliver", "p1 运回 1 份材料"],
    ["deliver", "p1 运回 1 份材料"],
    ["deliver", "p1 运回 2 份材料"],
    ["capture", "Delivered"],
    ["capture", "Delivered"],
    ["deliver", "Delivered"],
    ["delivery", "Delivered"],
    ["delivery", "Delivered"],
    ["other", "Delivered"],
    ["delivery", "Delivered"],
  ].map(([kind, message], tick) => Object.freeze({ kind, message, tick }));
  const groups = eventGroups(Object.freeze(events));
  assert.deepEqual(
    groups.map((group) => group.length),
    [1, 1, 2, 1, 1, 1, 1, 2],
  );
  assert.deepEqual(groups.flat(), [...events].reverse());
  assert.deepEqual(eventGroups([]), []);
});
