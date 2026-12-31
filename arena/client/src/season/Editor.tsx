import { useState } from "react";
import { Preview, usePreview } from "./Preview";
import type { Project, Rollback, Seat, State } from "./api";
import { editorProject, type SavedProject } from "./project";
import { readProject, useProject } from "./useProject";
import { useSeasonRead } from "./useSeasonRead";
import { selectStyle, Versions } from "./Versions";
import { taskExample } from "./tasks/example";

type Props = {
  tasksEnabled: boolean;
  seat: Seat;
  actors: State["actors"];
  script: State["script"];
  disabled: boolean;
  settled: boolean;
  publish: (data: Project | Rollback) => Promise<boolean>;
  clearReceipt: () => void;
};

export function Editor(props: Props) {
  const { data, error } = useSeasonRead<SavedProject | null>(
    props.seat,
    "/scripts",
  );
  const initial = readProject(data);
  if (!initial.project)
    return <p>{error?.message || initial.error || "读取项目中…"}</p>;
  return <ProjectEditor {...props} initial={initial.project} />;
}

function ProjectEditor({
  tasksEnabled,
  seat,
  actors,
  script,
  disabled,
  settled,
  publish,
  clearReceipt,
  initial,
}: Props & { initial: Project }) {
  const [history, setHistory] = useState(false);
  const { project, draft, file, setFile, edit, replace, deployed, error } =
    useProject(seat, initial);
  const { entry, files } = project;
  const preview = usePreview(seat, project);
  if (preview.trial)
    return (
      <Preview
        {...preview}
        trial={preview.trial}
        actors={actors}
        settled={settled}
      />
    );
  const unavailable = disabled || settled || !files[entry]?.trim();
  function take(next?: Project) {
    if (
      history &&
      draft &&
      !window.confirm("取回此版本将替换未发布的本地草稿，是否继续？")
    )
      return;
    replace(next);
    clearReceipt();
    setHistory(false);
  }
  return (
    <>
      <div className="sc-row">
        <small>
          {script
            ? `已发布 · 第 ${script.publishedAtTick} 刻 · ${script.sourceHash.slice(0, 12)}`
            : "预制策略"}
        </small>
        <button
          disabled={disabled}
          onClick={() => {
            clearReceipt();
            setHistory(!history);
          }}
        >
          {history ? "返回编辑" : "版本历史"}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {history ? (
        <Versions
          key={script?.sourceHash}
          seat={seat}
          disabled={disabled}
          settled={settled}
          take={take}
          rollback={async (sourceHash, next) => {
            if (await publish({ sourceHash })) {
              deployed(next, true);
              setHistory(false);
            }
          }}
        />
      ) : (
        <>
          <div className="sc-row sq-samples">
            <b>
              {entry} {draft && "· 草稿"}
            </b>
            <button disabled={disabled || !draft} onClick={() => take()}>
              还原
            </button>
            <button
              disabled={disabled}
              onClick={() => take(editorProject(null))}
            >
              采集示例
            </button>
            {tasksEnabled && (
              <button
                disabled={disabled}
                onClick={() => {
                  if (
                    !draft ||
                    window.confirm(
                      "载入任务示例将替换未发布的本地草稿，是否继续？",
                    )
                  )
                    take(taskExample());
                }}
              >
                任务示例
              </button>
            )}
          </div>
          {Object.keys(files).length > 1 && (
            <select
              className="room-select"
              style={selectStyle}
              aria-label="项目文件"
              value={file}
              disabled={disabled}
              onChange={(e) => setFile(e.target.value)}
            >
              {Object.keys(files).map((name) => (
                <option key={name} value={name}>
                  {name}
                  {entry === name ? " · 入口" : ""}
                </option>
              ))}
            </select>
          )}
          <textarea
            aria-label="TypeScript 源码"
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            readOnly={disabled}
            value={files[file] ?? ""}
            onChange={(e) => {
              edit(e.target.value);
              clearReceipt();
            }}
          />
          <details>
            <summary>decide · 可用指令</summary>
            每人执行 priority 最大的一项，必填 actorId。move /
            claim（roomId）、gather、deliver、attack（targetId）、build（roomId，kind:
            "tower"）、repair（buildingId 为房间编号）。每刻移动一格。
          </details>
          <div className="sp-actions">
            <button
              disabled={unavailable}
              onClick={() => {
                clearReceipt();
                void preview.run();
              }}
            >
              试跑对比
            </button>
            <button
              className="sc-gold"
              disabled={unavailable}
              onClick={async () => {
                if (await publish(project)) deployed(project, false);
              }}
            >
              发布并启用
            </button>
          </div>
        </>
      )}
    </>
  );
}
