import assert from "node:assert/strict";
import test from "node:test";
import { seatLabels } from "../src/season/seatLabels.ts";

test("赛季按席位归属计数，托管或离线不改变标签", () => {
  const zh = seatLabels("zh-CN");
  assert.equal(zh.counts({ players: 4, bots: 3 }), "玩家席 1 · 补位 3");
  assert.equal(zh.counts({ players: 0, bots: 0 }), "玩家席 0 · 补位 0");
  assert.equal(zh.team("p1", false), "玩家席 p1");
  assert.equal(zh.team("bot-2", true), "补位 2");
  assert.match(zh.note, /TS.*不代表在线人数/);
});

test("English seat labels distinguish system fills from player seats", () => {
  const en = seatLabels("en-GB");
  assert.equal(en.counts({ players: 4, bots: 1 }), "Player seats 3 · System fills 1");
  assert.equal(en.team("p1", false), "Player seat p1");
  assert.equal(en.team("bot-2", true), "System fill 2");
  assert.match(en.note, /TS.*not players online/);
});

test("missing flags never imply a player seat or a system fill", () => {
  for (const language of ["zh", "en"]) {
    const labels = seatLabels(language);
    assert.equal(labels.counts({ players: 3 }), "");
    assert.equal(labels.team("bot-2"), "bot-2");
    assert.equal(labels.team("pve"), "pve");
  }
});
