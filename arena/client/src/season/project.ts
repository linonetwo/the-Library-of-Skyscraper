import type { Project } from "./api";
import { example } from "./example.ts";

export function editorProject(data: Project | null): Required<Project> {
  const entry = data?.entry ?? "main.ts";
  const files = data ? data.files : { "main.ts": example };
  if (typeof files[entry] !== "string")
    throw new Error(`找不到入口文件：${entry}`);
  return { entry, files };
}
