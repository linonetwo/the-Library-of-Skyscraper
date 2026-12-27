import test from "node:test";
import assert from "node:assert/strict";
import {cels, ruler} from "./ruler.mjs";

test("ground, crown, chin and inventory layers use one metric scale", () => {
  for (const c of cels) {
    const r = ruler(c, Math.PI/6);
    assert.equal(r.x(c.pivot),0);
    assert.equal(r.y(c.sole),0);
    assert.equal(r.y(c.crown),c.cm/100);
    assert.ok(Math.abs(r.y(c.chin)/r.y(c.crown)-0.75)<1e-7);
    assert.ok(r.y(0)>=r.y(c.crown));
  }
  const [small,hero,peer,tall]=cels.map(c=>ruler(c,Math.PI/6).projectedHeight);
  assert.equal(peer,hero);
  assert.ok(Math.abs(tall/small-188/122)<1e-7);
});
