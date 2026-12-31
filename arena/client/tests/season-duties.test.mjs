import assert from "node:assert/strict";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { defaults, readDuties, template } from "../src/season/duties/template.ts";

const source = (s) => `data:text/javascript,${encodeURIComponent(stripTypeScriptTypes(s))}`;
async function decide(jobs, actors, rooms = [], enemies = [], player = {}) {
  const { files } = template({ ...defaults, ...jobs });
  const main = files["main.ts"].replace("./gather", source(files["gather.ts"]));
  const rule = await import(source(main));
  const result = rule.decide({
    tick: 420,
    player: { id: "p1", home: "base", ...player },
    squad: { actors },
    world: { rooms: [room("base", 0), ...rooms], actors: [...actors, ...enemies] },
  });
  return result.intents;
}
const actor = (role, extra) => ({
  id: role,
  role,
  owner: "p1",
  roomId: "base",
  hp: 100,
  cargo: 0,
  cargoCapacity: 10,
  ...extra,
});
const room = (kind, q, resources = 0) => ({ id: kind, kind, q, r: 0, resources });

test("only exact templates restore duties, not edits or additional files", () => {
  const jobs = { ...defaults, scout: "gather", target: "pcg:-1:4" };
  const { files } = template(jobs);
  assert.deepEqual(readDuties({ files }), jobs);
  assert.equal(readDuties({ entry: "gather.ts", files }), undefined);
  for (const file of ["main.ts", "gather.ts", "other.ts"])
    assert.equal(readDuties({ files: { ...files, [file]: `${files[file] ?? ""}\n` } }), undefined);
});

test("one gatherer, guard at home, scout to nearby shelf; both gatherers share stock", async () => {
  const team = [actor("scout"), actor("gatherer"), actor("guard")];
  const rooms = [room("resource", 1, 1), room("shelf", 2)];
  const intents = await decide({}, team, rooms);
  assert.deepEqual(
    intents.map((a) => [a.actorId, a.roomId]),
    [
      ["scout", "shelf"],
      ["gatherer", "resource"],
    ],
  );
  assert.equal((await decide({ scout: "gather" }, team, rooms)).length, 1);
});

test("a reassigned worker returns cargo, then claims and holds the selected room", async () => {
  const issue = async (extra, owner = null) =>
    (await decide({ target: "hall" }, [actor("scout", extra)], [{ ...room("hall", 1), owner }]))[0];
  assert.equal((await issue({ roomId: "hall", cargo: 2 })).roomId, "base");
  assert.equal((await issue({ cargo: 2 })).type, "deliver");
  assert.equal((await issue({ roomId: "hall" })).type, "claim");
  assert.equal(await issue({ roomId: "hall" }, "p1"), undefined);
});

test("explicit core orders never depend on objective or phase; the server adjudicates claims", async () => {
  const core = { ...room("core", 0), id: "pcg:0:0" };
  const shelf = { ...room("shelf", 1), id: "pcg:4:1" };
  const jobs = { target: core.id };
  const atCore = actor("scout", { roomId: core.id });
  for (const player of [
    {}, { objective: null }, { phase: "conflict" }, { phase: "opening" },
    { objective: { phase: "expansion" } }, { objective: { phase: "conflict" } },
  ]) {
    const [claim] = await decide(jobs, [atCore], [core, shelf], [], player);
    assert.deepEqual([claim.type, claim.roomId], ["claim", core.id]);
    const [move] = await decide(jobs, [actor("scout")], [core, shelf], [], player);
    assert.deepEqual([move.type, move.roomId], ["move", core.id]);
  }
  assert.deepEqual(await decide(jobs, [atCore], [{ ...core, owner: "p1" }, shelf]), []);
  assert.deepEqual(await decide(jobs, [actor("scout")], [shelf]), []);
  assert.equal((await decide({}, [atCore], [core, shelf]))[0].roomId, shelf.id);
});

test("guard retreats when hurt, attacks a visible opponent and skips downed members", async () => {
  const orders = await decide(
    {},
    [actor("guard"), actor("scout", { hp: 0 }), actor("gatherer", { hp: 20, roomId: "hall" })],
    [room("hall", 1)],
    [actor("enemy", { owner: "p2" })],
  );
  assert.deepEqual(
    orders.map((a) => a.targetId ?? a.roomId),
    ["enemy", "base"],
  );
});
