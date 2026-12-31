import { useState } from "react";
import type { Project, Seat } from "./api";
import type { SavedProject } from "./project";
import { readProject } from "./useProject";
import { useSeasonRead } from "./useSeasonRead";
import { changes, type History } from "./versionDiff";

const path = "/scripts/versions";
type Detail = { project: SavedProject };
const detail = (hash?: string) =>
  hash ? `${path}/${encodeURIComponent(hash)}` : undefined;

export function Versions({
  seat,
  disabled,
  settled,
  take,
  rollback,
}: {
  seat: Seat;
  disabled: boolean;
  settled: boolean;
  take: (project: Project) => void;
  rollback: (hash: string, project: Project) => void;
}) {
  const [choice, setChoice] = useState("");
  const [confirming, setConfirming] = useState(false);
  const { data: history, error } = useSeasonRead<History>(seat, path);
  const hash = choice || history?.versions[0]?.sourceHash;
  const selected = useSeasonRead<Detail>(seat, detail(hash));
  const { project, error: projectError } = readProject(selected.data?.project);
  // Versions are sorted by use. Compare the original parent, not the next row.
  const parent = history?.versions.find(
    (v) => v.sourceHash === hash,
  )?.parentSourceHash;
  const available = history?.versions.some((v) => v.sourceHash === parent);
  const previous = useSeasonRead<Detail>(
    seat,
    detail(available ? parent : undefined),
  );
  const before = readProject(previous.data?.project);
  if (!history) return <p>{error?.message || "读取版本中…"}</p>;
  if (!hash) return <p>尚未发布过规则。</p>;
  return (
    <>
      <select
        className="room-select"
        style={selectStyle}
        aria-label="规则版本"
        disabled={disabled}
        value={hash}
        onChange={(e) => {
          setChoice(e.target.value);
          setConfirming(false);
        }}
      >
        {history.versions.map((v) => (
          <option key={v.sourceHash} value={v.sourceHash}>
            {history.activeSourceHash === v.sourceHash ? "当前 · " : ""}第{" "}
            {v.createdAtTick} 刻 · {v.sourceHash.slice(0, 12)}
          </option>
        ))}
      </select>
      {project ? (
        <>
          <p>
            入口 {project.entry} · {Object.keys(project.files).length} 个文件
          </p>
          {parent && (
            <small>
              {!available
                ? "上一版已不在最近版本中"
                : previous.error || before.error
                  ? "上一版暂时无法比较"
                  : before.project
                    ? changes(before.project, project)
                    : "正在比较…"}
            </small>
          )}
          <p>
            {confirming
              ? `下一拍切换到 ${hash.slice(0, 12)}，重置脚本内存。保留本地草稿和战况。`
              : "取回只改本地草稿，不影响当前规则。"}
          </p>
          <div className="sc-row">
            <button
              disabled={disabled}
              onClick={() =>
                confirming ? setConfirming(false) : take(project)
              }
            >
              {confirming ? "取消" : "取回为草稿"}
            </button>
            <button
              className="sc-gold"
              disabled={
                disabled || settled || hash === history.activeSourceHash
              }
              onClick={() =>
                confirming ? rollback(hash, project) : setConfirming(true)
              }
            >
              {confirming ? "确认回滚" : "热回滚"}
            </button>
          </div>
        </>
      ) : (
        <p>{selected.error?.message || projectError || "读取版本源码中…"}</p>
      )}
    </>
  );
}

export const selectStyle = {
  minHeight: 44,
  width: "100%",
  maxWidth: "100%",
  fontSize: 16,
};
