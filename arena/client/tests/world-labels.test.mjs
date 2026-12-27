import { test } from "node:test";
import assert from "node:assert/strict";
import { WorldLabels } from "../src/worldLabels.ts";

const text = () => ({ x: 0, y: 0, width: 80, height: 18, visible: true });

test("first choice keeps its slot, neighbours stack and furniture yields", () => {
  const layout = new WorldLabels(1);
  const focus = text(), other = text(), furniture = text();
  layout.place(focus, 100, 50, [0, -26], 200);
  layout.place(other, 120, 50, [0, -26], 200);
  layout.place(furniture, 110, 50, [0]);
  assert.equal(focus.y, -150);
  assert.equal(other.y, -176);
  assert.equal(furniture.visible, false);
});

test("avoid bodies, then restore the original anchor when clear", () => {
  const label = text();
  const layout = new WorldLabels(1);
  layout.reserve({ x: 0, y: 0, width: 52, height: 136 });
  layout.place(label, 0, -70, [0, -26]);
  assert.equal(label.y, -96);
  layout.place(label, 0, 0, [0]);
  assert.equal(label.visible, false);
  new WorldLabels(1).place(label, 0, -70, [0, -26]);
  assert.equal(label.visible, true);
  assert.equal(label.y, -70);
});

test("zooming out disables detail and preserves screen-space spacing", () => {
  for (const scale of [0.5, 1]) {
    const layout = new WorldLabels(scale);
    assert.equal(layout.detailed, scale === 1);
    const second = text();
    layout.place(text(), 0, 0, [0]);
    layout.place(second, 86, 0, [0]);
    assert.equal(second.visible, scale === 1);
  }
});
