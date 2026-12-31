import { useRef, useState } from "react";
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

function snapshot(key: string) {
  return {
    stored: localStorage.getItem(`${key}:project`),
    legacy: localStorage.getItem(key),
  };
}

function restore(key: string, base: Project) {
  try {
    const saved = snapshot(key);
    const { stored, legacy } = saved;
    if (stored !== null)
      return { saved, draft: editorProject(JSON.parse(stored)) };
    // Legacy drafts contain just the entry text.
    const draft =
      legacy === null
        ? undefined
        : { ...base, files: { ...base.files, [base.entry]: legacy } };
    return { saved, draft };
  } catch {
    // The published project is still editable without local storage.
    return { saved: undefined, draft: undefined };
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
  const [loaded] = useState(() => restore(key, initial));
  const saved = useRef(loaded.saved);
  const pending = useRef(false);
  const [draft, setDraft] = useState(loaded.draft);
  const project = draft ?? current;
  const [file, setFile] = useState(project.entry);
  const [error, setError] = useState("");
  // A different tab can change either key while a confirmation is open.
  function persist(next: Project | undefined, switching: boolean) {
    try {
      const previous = saved.current;
      const now = snapshot(key);
      if (
        !previous ||
        previous.stored !== now.stored ||
        previous.legacy !== now.legacy
      ) {
        setError(pveText().conflict);
        return false;
      }
      // Only a legacy entry needs its original published files attached.
      const migrate = now.stored === null && now.legacy !== null;
      if (switching && !pending.current && !migrate) return true;
      const stored = next ? JSON.stringify(next) : null;
      if (stored !== null) localStorage.setItem(`${key}:project`, stored);
      else localStorage.removeItem(`${key}:project`);
      if (now.legacy !== null) localStorage.removeItem(key);
      saved.current = { stored, legacy: null };
      pending.current = false;
      setError("");
      return true;
    } catch {
      setError(switching ? pveText().failed : pveText().saveFailed);
      return false;
    }
  }
  function preserve() {
    return persist(draft, true);
  }
  function save(next?: Project) {
    setDraft(next);
    pending.current = true;
    persist(next, false);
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
