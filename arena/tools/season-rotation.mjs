// Test input only. Emit projects for the authority; no client-side score model.
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { projects, strategies } from "./season-cycle-rules.mjs";

function directory(path) {
  const files = {};
  for (const file of readdirSync(path, {recursive:true})) {
    if (file.endsWith(".ts")) {
      files[file.replaceAll("\\", "/")] = readFileSync(join(path, file), "utf8");
    }
  }
  return { entry: "main.ts", files };
}
const entries = strategies.map(name => projects[name]
  ? { name, project: projects[name] } : { name, plan: { preset: name } });
if (process.env.ARENA_ROTATION_ENTRIES) {
  const players = JSON.parse(readFileSync(process.env.ARENA_ROTATION_ENTRIES, "utf8"));
  for (const [name, path] of Object.entries(players)) {
    entries.push({ name, project: directory(resolve(path)) });
  }
}
process.stdout.write(JSON.stringify(entries));
