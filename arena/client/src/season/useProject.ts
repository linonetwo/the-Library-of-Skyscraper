import { useState } from "react";
import { withEntry, type Project, type Seat } from "./api";
import { example } from "./example";

export const template: Project = {
  entry: "main.ts",
  files: { "main.ts": example },
};

function restore(key: string, base: Project): Project | undefined {
  try {
    const stored = localStorage.getItem(`${key}:project`);
    if (stored) {
      const project = withEntry(JSON.parse(stored));
      if (typeof project.files?.[project.entry] === "string") return project;
    }
    // Legacy drafts contain just the entry text.
    const legacy = localStorage.getItem(key);
    if (legacy !== null)
      return { ...base, files: { ...base.files, [base.entry]: legacy } };
  } catch {
    // The published project is still editable without local storage.
  }
}

export function useProject(seat: Seat, initial: Project) {
  const key = `arena.season.draft:${seat.seasonId}:${seat.playerId}`;
  const [current, setCurrent] = useState(initial);
  const [draft, setDraft] = useState(() => restore(key, initial));
  const project = draft ?? current;
  const [file, setFile] = useState(project.entry);
  const [error, setError] = useState("");
  function save(next?: Project) {
    setDraft(next);
    try {
      if (next) localStorage.setItem(`${key}:project`, JSON.stringify(next));
      else localStorage.removeItem(`${key}:project`);
      localStorage.removeItem(key);
      setError("");
    } catch {
      setError("本地草稿保存失败，请在关闭前复制源码。");
    }
  }
  function replace(next?: Project) {
    save(next);
    setFile((next ?? current).entry);
  }
  function deployed(next: Project, rollback: boolean) {
    setCurrent(next);
    if (!rollback) save();
    else if (!draft) setFile(next.entry);
  }
  function edit(text: string) {
    save({ ...project, files: { ...project.files, [file]: text } });
  }
  return { project, draft, file, setFile, edit, replace, deployed, error };
}
