import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";

const run = (...args) => spawnSync(process.execPath,["identity/batch.mjs",...args],{
  cwd:new URL(".",import.meta.url), encoding:"utf8",
});
function orders(...args) {
  const result = run(...args);
  assert.equal(result.status,0,result.stderr);
  return result.stdout.trim().split("\n").map(line => JSON.parse(line));
}
const fixed = ["--character","hero-18","--batch","dec28","--skin"];

test("gallery-01 remains the default", () => {
  const rows = orders();
  assert.deepEqual(rows.map(r => r.usage),["scene","scale","dialogue","key-art"]);
  assert.ok(rows.every(r => r.revision==="gallery-01" && r.prompt));
});

test("two fixed looks share identity, not directions for narrative art", () => {
  const rows = orders(...fixed,"base,rain");
  assert.equal(rows.length,68);
  assert.equal(new Set(rows.map(r => r.id)).size,68);
  for (const row of rows) {
    assert.deepEqual(row.locks,rows[0].locks);
    assert.equal(row.prompt.includes("暖雨黄色"),row.skin==="rain");
    assert.equal(row.batch,"dec28");
    assert.ok(row.references.length && row.review.length);
    if (row.direction) {
      assert.equal(row.heads,4);
      assert.ok(row.frames.every(f => f.foot===null && row.prompt.includes(f.pose)));
    } else assert.equal(row.heads,7);
  }
});

test("eight cast sheets retain the same hand and six beats", () => {
  const rows = orders(...fixed,"base","--groups","staff-cast");
  assert.equal(new Set(rows.map(r => r.direction)).size,8);
  for (const r of rows) {
    assert.equal(r.columns,3);
    assert.match(r.prompt,/本人右手.*黄铜菱形杖尖.*蓝宝石/);
    assert.deepEqual(r.frames.map(f => f.pose),["起手","蓄","送杖","释放","回收","收势"]);
    assert.ok(r.frames.every(f => f.staffTip===null && r.prompt.includes(f.instruction)));
  }
});

test("one staff strip, with per-frame capture fields", () => {
  const rows = orders(...fixed,"rain","--groups","staff-hit","--directions","back");
  assert.equal(rows.length,1);
  assert.equal(rows[0].id,"dec28/hero-18/rain/staff-hit/back");
  assert.equal(rows[0].frames.length,4);
  assert.ok(rows[0].frames.every(f => f.staffTip===null));
});

test("bad selections never emit partial batches", () => {
  for (const args of [["base,bad"],["rain,rain"],["base","--groups","unknown"],
    ["base","--directions","east"],["base","--character","../other"]]) {
    const result = run(...fixed,...args);
    assert.notEqual(result.status,0);
    assert.equal(result.stdout,"");
  }
});
