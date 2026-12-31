import assert from "node:assert/strict";
import test from "node:test";
import { openingRoom } from "./openingRoom.ts";

test("rejoin favours the living squad over detached territory or enemies", () => {
  const rooms = [0, 12, 13, -12].map((q) => ({ id: String(q), q, r: 0 }));
  const player = { id: "p9", home: "0" };
  const ally = (q) => ({ owner: player.id, hp: 30, roomId: String(q) });
  const actors = [ally(-12), ally(13), ally(12), { ...ally(-12), owner: "p2" }];
  assert.equal(openingRoom({ rooms, player, actors }).id, "12");
  actors.forEach((a) => { a.hp = 0; });
  assert.equal(openingRoom({ rooms, player, actors }).id, player.home);
});
