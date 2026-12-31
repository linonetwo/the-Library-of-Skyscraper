import type { Project } from "./api";

type Version = {
  sourceHash: string;
  parentSourceHash?: string;
  entry: string;
  createdAtTick: number;
};
export type History = { activeSourceHash: string | null; versions: Version[] };

export function changes(before: Project, after: Project) {
  const old = Object.keys(before.files),
    next = Object.keys(after.files);
  const added = next.filter((f) => !Object.hasOwn(before.files, f)).length;
  const removed = old.filter((f) => !Object.hasOwn(after.files, f)).length;
  const edited = old.filter(
    (f) => Object.hasOwn(after.files, f) && before.files[f] !== after.files[f],
  ).length;
  return `相对上一版：新增 ${added}、修改 ${edited}、删除 ${removed} 个文件`;
}
