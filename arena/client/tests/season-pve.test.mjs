import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useProject } from "../src/season/useProject.ts";
import { alternateStock, encounter, isPveGuard } from "../src/season/pve.ts";

const stock = { id: "site", kind: "resource", resources: 10, q: 1, r: 0 };
const pve = { trigger: "resource_pressure", threshold: 17 };
const guard = { owner: "pve", role: "guard", roomId: stock.id, hp: 45 };

test("visible guards supersede warnings in both languages", () => {
  const site = { ...stock, pve: { ...pve, spawnAtTick: 40 } };
  assert.match(encounter(site, [], "en-US").label, /due on tick 40/);
  assert.match(encounter(site, [guard], "en").label, /present · HP 45/);
  assert.match(encounter(site, [guard], "zh").label, /守卫已出现/);
});

test("legacy entry survives sample deployment and remount with its original imports", (t) => {
  const key = "arena.season.draft:test-1:p1";
  const source = "import './lib'";
  const storage = new Map([[key, source]]);
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => {
    if (old) Object.defineProperty(globalThis, "localStorage", old);
    else delete globalThis.localStorage;
  });
  let full = true;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k) => storage.get(k) ?? null,
      removeItem: (k) => storage.delete(k),
      setItem(k, v) {
        if (full) throw new Error("quota");
        storage.set(k, v);
      },
    },
  });
  function mount(initial, scope) {
    let hook;
    function Editor() {
      hook = useProject({ seasonId: "test-1", playerId: "p1" }, initial, scope);
      return null;
    }
    renderToStaticMarkup(createElement(Editor));
    return hook;
  }
  const files = { "src/app.ts": "// live", "src/lib.ts": "export {}" };
  const personal = mount({ entry: "src/app.ts", files });
  assert.equal(personal.preserve(), false);
  assert.equal(storage.get(key), source);
  full = false;
  assert.equal(personal.preserve(), true);
  assert.equal(storage.has(key), false);
  const sample = { entry: "main.ts", files: { "main.ts": "// escort" } };
  mount(sample, "escort").edit("// edited escort");
  personal.deployed(sample, true);
  assert.deepEqual(mount(sample).project, {
    entry: "src/app.ts",
    files: { ...files, "src/app.ts": source },
  });
  assert.equal(
    mount(sample, "escort").project.files["main.ts"],
    "// edited escort",
  );
});

test("trigger, warning, visible guard and cooldown are distinct observations", () => {
  const room = { ...stock, pve };
  assert.equal(encounter(stock, []), undefined);
  assert.match(encounter(room, []).label, /17 份/);
  const warning = { ...stock, pve: { ...pve, spawnAtTick: 59 } };
  assert.match(encounter(warning, []).label, /第 59 拍/);
  assert.equal(encounter(room, [guard]).badge, "守卫 ♥45");
  assert.equal(encounter(room, [{ ...guard, hp: 0 }]).kind, "risk");
  assert.equal(encounter(room, [{ ...guard, roomId: "elsewhere" }]).badge, "");
  assert.equal(isPveGuard({ ...guard, owner: "p2" }), false);
});

test("shelf and core have their own conditions; neither predicts a spawn", () => {
  for (const [trigger, label] of [
    ["research_started", /扩张期/],
    ["time", /冲突期/],
  ]) {
    const room = { id: "other", pve: { trigger, threshold: 1 } };
    assert.match(encounter(room, []).label, label);
    assert.equal(encounter(room, []).badge, "");
    room.pve.spawnAtTick = 402;
    assert.match(encounter(room, []).badge, /402/);
  }
});

test("a detour uses unmarked visible stock, excluding occupied and depleted sites", () => {
  const state = {
    player: { home: "base", id: "p1" },
    rooms: [
      { id: "base", q: 0, r: 0, kind: "base" },
      { ...stock, pve },
      { ...stock, id: "empty", resources: 0 },
      { ...stock, id: "occupied", owner: "p2" },
      { ...stock, id: "contested" },
    ],
    actors: [{ ...guard, roomId: "contested", owner: "p2" }],
  };
  assert.equal(alternateStock(state), undefined);
  state.rooms.push(
    { ...stock, id: "far", q: -4 },
    { ...stock, id: "near", q: -1 },
  );
  assert.equal(alternateStock(state).id, "near");
});
