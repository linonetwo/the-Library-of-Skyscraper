import type { Project } from "./api";
import { example } from "./example.ts";

export type SavedProject = { entry?: string; files: Project["files"] };

export function editorProject(data: SavedProject | null): Project {
  const entry = data?.entry ?? "main.ts";
  const files = data ? data.files : { "main.ts": example };
  if (typeof files[entry] !== "string")
    throw new Error(`找不到入口文件：${entry}`);
  return { entry, files };
}
