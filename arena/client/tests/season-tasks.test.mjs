import { test } from "node:test";
import assert from "node:assert/strict";
import { stripTypeScriptTypes } from "node:module";
import { byPriority, taskComparison } from "../src/season/tasks/queue.ts";
import { taskExample } from "../src/season/tasks/example.ts";

test("sort without mutating authority order; align by task id even after a priority change", () => {
  const a = { id: "a", priority: 1 },
    b = { id: "b", priority: 2 },
    c = { id: "c", priority: 2 };
  const online = { items: Object.freeze([a, b, c]) };
  assert.deepEqual(byPriority(online), [b, c, a]);
  const next = { ...a, priority: 3 },
    d = { id: "d", priority: 2 };
  assert.deepEqual(taskComparison(online, { items: [next, d] }), [
    { id: "a", before: a, after: next },
    { id: "d", before: undefined, after: d },
    { id: "b", before: b, after: undefined },
    { id: "c", before: c, after: undefined },
  ]);
});

const url = (s) =>
  `data:text/javascript,${encodeURIComponent(stripTypeScriptTypes(s))}`;
const { entry, files } = taskExample();
const duties = files["duties.ts"].replace("./gather", url(files["gather.ts"]));
const { decide } = await import(
  url(files[entry].replace("./duties", url(duties)))
);
const actor = {
  id: "p1-gatherer",
  role: "gatherer",
  owner: "p1",
  roomId: "base",
  hp: 100,
  cargo: 0,
  cargoCapacity: 10,
};
const stock = (id, q, resources) => ({
  id,
  q,
  r: 0,
  resources,
  kind: "resource",
});
const source = stock("far", 2, 20),
  near = stock("near", 1, 10);
function run(previous, rooms, change = {}) {
  const worker = { ...actor, ...change };
  return decide({
    squad: { actors: [worker] },
    player: { id: "p1", home: "base" },
    world: {
      rooms: [{ ...stock("base", 0, 0), kind: "base" }, ...rooms],
      actors: [worker],
    },
    tasks: { items: previous ? [previous] : [] },
  });
}

test("task example resumes a visible destination, reassigns depleted stock and switches to delivery", () => {
  const first = run(null, [source]);
  const task = first.taskPatches[0].task;
  assert.equal(task.id, "supply:p1-gatherer");
  assert.equal(task.kind, "gather");
  const old = { ...task, sourceHash: "previous", updatedAtTick: 5 };
  const resumed = run(old, [near, source]);
  assert.equal(resumed.intents[0].roomId, source.id);
  assert.equal(resumed.taskPatches, undefined);
  const next = run(old, [near, { ...source, resources: 0 }]);
  assert.equal(next.taskPatches[0].task.roomId, near.id);
  assert.equal(
    run(old, [source], { roomId: source.id }).intents[0].type,
    "gather",
  );
  const home = run(old, [source], { roomId: source.id, cargo: 10 });
  const delivery = home.taskPatches[0].task;
  assert.deepEqual(
    [delivery.kind, delivery.roomId, home.intents[0].roomId],
    ["deliver", "base", "base"],
  );
  const arrived = run(delivery, [source], { cargo: 10 });
  assert.equal(arrived.intents[0].type, "deliver");
  assert.equal(arrived.taskPatches, undefined);
  assert.equal(run(delivery, [source]).taskPatches[0].task.kind, "gather");
  assert.equal(run(old, []).taskPatches[0].task.status, "blocked");
});
