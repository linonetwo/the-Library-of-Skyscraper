import test from "node:test";
import assert from "node:assert/strict";
import { editorProject } from "../src/season/project.ts";
import { example } from "../src/season/example.ts";

test("a published project without entry opens its own main.ts", () => {
  const files = { "main.ts": "export function decide() {}", "lib.ts": "" };
  const project = editorProject({ files });
  assert.equal(project.entry, "main.ts");
  assert.equal(project.files[project.entry], files["main.ts"]);
  assert.deepEqual(project.files, files);
});

test("only a new project starts with the example; explicit entries are preserved", () => {
  assert.deepEqual(editorProject(null), {
    entry: "main.ts",
    files: { "main.ts": example },
  });
  const project = { entry: "rules.ts", files: { "rules.ts": "", "main.ts": "other" } };
  assert.deepEqual(editorProject(project), project);
  assert.throws(() => editorProject({ files: {} }), /main\.ts/);
});
