import test from "node:test";
import assert from "node:assert/strict";
import { stripTypeScriptTypes } from "node:module";
import { example } from "../src/season/example.ts";

// Execute the exact TypeScript offered by the editor, not a copy of its logic.
const js = stripTypeScriptTypes(example);
const { decide } = await import(`data:text/javascript,${encodeURIComponent(js)}`);
const room = (q, r = 4, resources = 0) => ({ id: `pcg:${q}:${r}`, q, r, resources });
const base = room(0);
function order(here, cargo, rooms, target = null) {
  return decide({
    player: { home: base.id, plan: { target } },
    squad: { actors: [{ id: "a", roomId: here.id, cargo, cargoCapacity: 10, hp: 100 }] },
    world: { rooms },
  }).intents[0];
}

test("west-first moving visibility cannot pull the example away from base for 15 ticks", () => {
  let q = 0, cargo = 0, delivered = 0;
  for (let tick = 1; tick <= 15; tick++) {
    // Keep revealing stock two steps west, ordered like the server's BTreeSet.
    const rooms = [];
    for (let x = Math.min(q, 0) - 2; x <= 2; x++) {
      if (Math.abs(x) <= 2 || Math.abs(q - x) <= 2)
        rooms.push(room(x, 4, x < 0 ? 40 : 0));
    }
    const action = order(room(q), cargo, rooms);
    if (action.type === "move") {
      const target = rooms.find(r => r.id === action.roomId);
      q += Math.sign(target.q - q);
    } else if (action.type === "gather") {
      assert.ok(q < 0);
      cargo += 5;
    } else {
      assert.equal(action.type, "deliver");
      assert.equal(q, 0);
      delivered += cargo;
      cargo = 0;
    }
  }
  assert.equal(delivered, 30);
});

test("prefer base distance, then actor distance; gather in place and deliver even partial loads", () => {
  const here = room(2), west = room(-1, 4, 40), east = room(1, 4, 40);
  const rooms = [west, base, east, here, room(3, 4, 40)];
  assert.equal(order(here, 0, rooms).roomId, east.id);
  assert.equal(order(here, 0, rooms, west.id).roomId, west.id);
  assert.equal(order(east, 5, rooms, west.id).type, "gather");
  assert.equal(order(east, 10, rooms).roomId, base.id);
  assert.equal(order(here, 5, rooms).roomId, base.id);
  assert.equal(order(base, 5, rooms).type, "deliver");
});

function crew(left, members) {
  const near = room(1, 4, left), far = room(3, 4, 40);
  const actors = members.map(([q, cargo], i) => ({
    id: String(i), roomId: room(q).id, cargo, cargoCapacity: 10, hp: 100,
  }));
  const { intents } = decide({
    player: { home: base.id, plan: { target: near.id } },
    squad: { actors }, world: { rooms: [base, near, far] },
  });
  assert.equal(near.resources, left);
  return actors.map(a => {
    const intent = intents.find(o => o.actorId === a.id);
    return intent.roomId ?? intent.type;
  });
}

test("last unit goes to one local worker before incoming teammates reserve a slot", () => {
  assert.deepEqual(crew(1, [[0,0], [1,0], [1,0]]), [room(3).id, "gather", room(3).id]);
  assert.deepEqual(crew(3, [[1,9], [1,0], [0,1]]), [base.id, "gather", "deliver"]);
});

test("reserve up to five per arrival, allowing a partial final load", () => {
  const incoming = [[0,0], [0,0], [0,0]];
  assert.deepEqual(crew(5, incoming), [room(1).id, room(3).id, room(3).id]);
  assert.deepEqual(crew(6, incoming), [room(1).id, room(1).id, room(3).id]);
  assert.deepEqual(crew(3, [[1,9], [1,8], [0,0]]), ["gather", "gather", room(3).id]);
});
