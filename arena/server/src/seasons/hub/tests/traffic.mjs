// Launch with the ignored official_http_traffic Rust test. Synthetic seats
// live for this process only; no external hosts or credentials are needed.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";

const base = `http://127.0.0.1:${Number(process.argv[2])}`;
const seats = Number(process.env.ARENA_HTTP_SEATS);
const duration = Number(process.env.ARENA_HTTP_SECONDS ?? 90) * 1000;
const prefix = process.env.ARENA_PROBE_PREFIX;
const code = await readFile("../script-sdk/examples/season-pages.ts", "utf8");
const { seasons } = await fetch(`${base}/api/seasons`).then(r => r.json());
const ids = seasons.filter(s => s.players === seats).map(s => s.id);
assert.equal(ids.length, 9);
assert.ok(Number.isInteger(seats) && seats > 0 && duration >= 10000);
const samples = new Map();
const counts = new Map();
const latest = new Map();
let bytes = 0;
let failures = 0;
function record(key, n) {
  if (!samples.has(key)) samples.set(key, []);
  samples.get(key).push(Math.round(n));
}
async function request(id, seat, endpoint, project) {
  const start = performance.now();
  try {
    const r = await fetch(`${base}/api/seasons/${id}/${endpoint}`, {
      method: project ? "POST" : "GET",
      headers: {
        authorization: `Bearer ${prefix}:${id}:${seat}`,
        "content-type": "application/json",
      },
      body: project && JSON.stringify(project),
      signal: AbortSignal.timeout(15000),
    });
    const payload = await r.text();
    bytes += Buffer.byteLength(payload);
    counts.set(r.status, (counts.get(r.status) || 0) + 1);
    if (!r.ok) throw Error(`HTTP ${r.status}`);
    const data = JSON.parse(payload);
    if (endpoint === "state") assert.equal(data.player.id, `p${seat + 1}`);
    if (endpoint === "scripts/preview") {
      assert.equal(data.active.error, null);
      assert.equal(data.draft.error, null);
    }
    record(endpoint, performance.now() - start);
  } catch (err) {
    if (++failures <= 5) console.log(endpoint, err.message);
  }
}

async function metrics() {
  const text = await fetch(`${base}/metrics/seasons`).then(r => r.text());
  const totals = {};
  const turns = new Map();
  for (const [, name, id, raw] of text.matchAll(/arena_season_(\w+)\{season="([^"]+)"\} (\d+)/g)) {
    if (!ids.includes(id)) continue;
    const value = Number(raw);
    if (name.endsWith("_total")) totals[name] = (totals[name] ?? 0) + value;
    if (name === "behind_ticks") record(name, value);
    if (name === "tick") turns.set(id, value);
    if (["turn_milliseconds","script_milliseconds"].includes(name) &&
        latest.has(id) && turns.get(id) !== latest.get(id)) record(name, value);
  }
  for (const [id, tick] of turns) latest.set(id, tick);
  return totals;
}

// One state read per seat per tick, alternate trajectory/report per 10 reads.
// Stagger all worlds across five seconds. Rotate one edit or preview per 5s.
const start = performance.now();
const active = new Set();
function send(...args) {
  const pending = request(...args).finally(() => active.delete(pending));
  active.add(pending);
}
let cursor = 0;
let edit = 0;
let nextSample = 0;
const initial = await metrics();
const starts = new Map(latest);
while (performance.now() - start < duration) {
  const ms = performance.now() - start;
  const count = Math.floor(ms * seats * ids.length / 5000);
  while (cursor < count) {
    const id = ids[cursor % ids.length];
    const seat = Math.floor(cursor / ids.length) % seats;
    send(id, seat, "state");
    if (cursor % 10 === 0) send(id, seat, cursor % 20 === 0 ? "timeline" : "report");
    cursor++;
  }
  if (ms >= edit * 5000) {
    const files = { "main.ts": `${code}\n// revision ${edit}` };
    send(ids[edit % ids.length], edit % seats, edit % 2 ? "scripts" : "scripts/preview", { files });
    edit++;
  }
  if (ms >= nextSample) {
    await metrics();
    nextSample = ms + 240;
  }
  await wait(20);
}
await Promise.all(active);
const totals = await metrics();
console.log({ seats, duration, bytes, failures, counts: Object.fromEntries(counts), ...totals });
for (const [name, values] of samples) {
  values.sort((a, b) => a - b);
  console.log(name, "n", values.length, "p95", values[Math.ceil(values.length * .95) - 1], "max", values.at(-1));
}
assert.equal(failures, 0);
for (const id of ids) assert.ok(latest.get(id) > starts.get(id), `${id} stalled`);
assert.ok(totals.script_calls_total - initial.script_calls_total >= ids.length * seats);
assert.ok(samples.get("state").length >= Math.floor(duration / 5000 - 1) * seats * ids.length);
assert.ok(samples.has("scripts/preview") && samples.has("scripts"));
assert.equal(totals.checkpoint_errors_total, 0);
assert.equal(totals.script_errors_total, 0);
