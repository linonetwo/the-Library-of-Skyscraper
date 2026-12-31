import { useState } from "react";
import type { Project, Seat } from "./api";
import { editorProject, type SavedProject } from "./project.ts";
import { pveText } from "./pve.ts";

export function readProject(data?: SavedProject | null): {
  project?: Project;
  error?: string;
} {
  if (data === undefined) return {};
  try {
    return { project: editorProject(data) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

function restore(key: string, base: Project): Project | undefined {
  try {
    const stored = localStorage.getItem(`${key}:project`);
    if (stored) {
      return editorProject(JSON.parse(stored));
    }
    // Legacy drafts contain just the entry text.
    const legacy = localStorage.getItem(key);
    if (legacy !== null)
      return { ...base, files: { ...base.files, [base.entry]: legacy } };
  } catch {
    // The published project is still editable without local storage.
  }
}

export function useProject(
  seat: Seat,
  initial: Project,
  scope?: "team" | "escort",
) {
  const seatKey = `arena.season.draft:${seat.seasonId}:${seat.playerId}`;
  const key = scope ? `${seatKey}:${scope}` : seatKey;
  const [current, setCurrent] = useState(initial);
  const [draft, setDraft] = useState(() => restore(key, initial));
  const project = draft ?? current;
  const [file, setFile] = useState(project.entry);
  const [error, setError] = useState("");
  // A legacy entry depends on the current published files. Snapshot them
  // before a sample or rollback can replace that base.
  function preserve() {
    try {
      if (draft) {
        localStorage.setItem(`${key}:project`, JSON.stringify(draft));
        localStorage.removeItem(key);
      } else if (localStorage.getItem(key) !== null) {
        throw new Error("Unread draft");
      }
      setError("");
      return true;
    } catch {
      setError(pveText().failed);
      return false;
    }
  }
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
  function deployed(next: Project, keepDraft: boolean) {
    setCurrent(next);
    if (!keepDraft) save();
    else if (!draft) setFile(next.entry);
  }
  function edit(text: string) {
    save({ ...project, files: { ...project.files, [file]: text } });
  }
  return {
    project,
    draft,
    file,
    setFile,
    edit,
    replace,
    deployed,
    error,
    preserve,
  };
}
