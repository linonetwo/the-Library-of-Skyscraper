import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { build } from "../node_modules/esbuild/lib/main.js";

const { outputFiles } = await build({
  entryPoints: [
    fileURLToPath(
      new URL("../src/season/reports/ScriptHistory.tsx", import.meta.url),
    ),
  ],
  bundle: true,
  write: false,
  format: "esm",
  jsx: "automatic",
  loader: { ".css": "empty" },
});
const { ScriptHistory } = await import(
  `data:text/javascript,${encodeURIComponent(outputFiles[0].text)}`
);
const render = (health) => renderToStaticMarkup(ScriptHistory({ health }));

test("old and unused reports stay blank; successful decisions use a single line", () => {
  assert.equal(render(undefined), "");
  assert.equal(
    render({ firstTick: null, decisions: 0, failures: 0, incidents: [] }),
    "",
  );
  const html = render({
    firstTick: 0,
    decisions: 23,
    failures: 0,
    incidents: [],
  });
  assert.match(html, /^<small>第 0 拍起 · 脚本执行 23 次，全部成功<\/small>$/);
});

test("totals are authoritative, incidents use result ticks and do not imply current execution", () => {
  const incident = {
    sourceHash: "a".repeat(64),
    publishedAtTick: 0,
    firstTick: 8,
    lastTick: 9,
    failures: 2,
    message: "<bad>\nline two",
    recoveredAtTick: 10,
  };
  const html = render({
    firstTick: 1,
    decisions: 34,
    failures: 7,
    incidents: [
      incident,
      {
        ...incident,
        publishedAtTick: 17,
        firstTick: 18,
        lastTick: 18,
        failures: 1,
        recoveredAtTick: null,
      },
    ],
  });
  assert.match(html, /失败 7 次/);
  assert.match(html, /第 8–9 拍.*第 10 拍恢复.*第 18 拍.*无恢复记录/s);
  assert.match(html, /第 17 拍发布/);
  assert.ok(html.includes(incident.sourceHash));
  assert.ok(html.includes("&lt;bad&gt;\nline two"));
  assert.doesNotMatch(html, /运行中|仍在|第 18–18 拍|<bad>/);
});
