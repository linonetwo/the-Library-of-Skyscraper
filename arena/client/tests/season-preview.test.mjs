import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import {build} from "../node_modules/esbuild/lib/main.js";

const {outputFiles} = await build({
  entryPoints: [fileURLToPath(new URL("../src/season/compareOrders.ts", import.meta.url))],
  bundle: true, write: false, format: "esm",
});
const {compareOrders} = await import(`data:text/javascript,${encodeURIComponent(outputFiles[0].text)}`);

test("match by actor, comparing movement targets and study technology", () => {
  const active = {orders:{
    guard:{type:"move",target:"pcg:4:1"},
    scout:{type:"study",target:["pcg:2:3","logistics"]},
    gatherer:{type:"wait"},
  }};
  const draft = {orders:{
    gatherer:{type:"wait"},
    scout:{type:"study",target:["pcg:2:3","catalog"]},
    guard:{type:"move",target:"pcg:3:1"},
  }};
  const rows=compareOrders({active,draft});
  assert.deepEqual(rows.map(r=>r.changed),[true,true,false]);
  assert.equal(rows[0].candidate,"移动 (3, 1)");
  assert.equal(rows[1].candidate,"研读 编目 (2, 3)");
  const failed=compareOrders({active:{error:"boom"},draft});
  assert.equal(failed.length,3);
  assert.ok(failed.every(r=>r.online==="—" && !r.changed));
});
