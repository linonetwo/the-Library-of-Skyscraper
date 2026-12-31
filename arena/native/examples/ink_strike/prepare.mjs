// One-time asset conversion. Optional --drill creates two *local training*
// sessions using public commands; neither a timeline nor an outcome is scripted.
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";

const [out, mode, origin] = process.argv.slice(2);
if (!out || (mode && mode !== "--drill"))
  throw Error("prepare.mjs OUTPUT [--drill http://127.0.0.1:8787]");
await mkdir(out, { recursive: true });

async function record(interrupt) {
  const base = new URL("/api/sessions", origin);
  assert.ok(base.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
  const call = async (url, body, token) => {
    const response = await fetch(url, {
      method: body ? "POST" : "GET",
      redirect: "error",
      headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw Error(`Training request failed: ${response.status}`);
    return response.json();
  };
  const { sessionId, token, playerId } = await call(base, {
    mode: "training", scenarioId: "seal-contest", seed: 42,
  });
  const request = (path, body) => call(`${base}/${sessionId}/${path}`, body, token);
  const command = body => request("commands", body);
  const step = ticks => command({ type: "step", ticks });
  const actorId = `${playerId}-guard`, targetId = "drill-guardian-b";
  const guard = s => s.actors.find(actor => actor.id === actorId);
  const start = await request("state");
  assert.ok(start.paused && start.simulationVersion === 8);
  await command({ type: "rule", preset: "gather", retreatHp: 0 });
  await command({ type: "equip", actorId, appearance: { ...guard(start).appearance, weapon: true } });
  let s = await command({ type: "move", actorId, roomId: "room-3" });
  while (s.tick < 45 && (guard(s).roomId !== "room-3" || guard(s).travel)) s = await step(1);
  if (!interrupt) await step(6);
  const cast = await command({ type: "cast", skillId: "ink-strike", actorId, targetId });
  await step(5);
  const { frames } = await request("replay/timeline");
  // Omit credentials, authored rules, event messages and other players.
  const window = frames.filter(f => f.tick >= cast.tick && f.tick <= cast.tick + 5)
    .map(({ operationIndex, tick, snapshot: s }) => ({
      operationIndex, tick,
      snapshot: {
        tick: s.tick, simulationVersion: s.simulationVersion, tickDurationMs: s.tickDurationMs,
        actors: s.actors.map(({ id, roomId, worldPosition, hp }) => ({ id, roomId, worldPosition, hp })),
        enemies: s.enemies.map(({ id, roomId, worldPosition, hp }) => ({ id, roomId, worldPosition, hp })),
        rooms: s.rooms.map(({ id }) => ({ id })),
        worldMap: { rooms: s.worldMap.rooms },
        tactics: { actorStates: s.tactics.actorStates },
        events: s.events.filter(e => e.tactical?.action === "cast")
          .map(({ id, tick, tactical }) => ({ id, tick, tactical })),
      },
    }));
  const file = interrupt ? "interrupted.json" : "released.json";
  await writeFile(join(out, file), JSON.stringify({ frames: window }), { flag: "wx" });
  console.log(file, window.at(-1).snapshot.events.map(e => [e.tick, e.tactical.phase, e.tactical.values]));
}

if (mode === "--drill") {
  await record(false);
  await record(true);
}
const { chromium } = createRequire(new URL("../../../e2e/package.json", import.meta.url))("playwright");
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const name of ["cast", "hit"]) {
    const src = new URL(`../../../client/src/spells/demo/${name}-cels.webp`, import.meta.url);
    const png = await page.evaluate(async data => {
      const image = new Image();
      image.src = "data:image/webp;base64," + data;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      if (image.width !== 1440 || image.height !== 896) throw Error("Unexpected cel registration");
      canvas.getContext("2d").drawImage(image, 0, 0);
      return canvas.toDataURL().split(",")[1];
    }, await readFile(src, "base64"));
    await writeFile(join(out, `${name}.png`), Buffer.from(png, "base64"), { flag: "wx" });
  }
} finally {
  await browser.close();
}
