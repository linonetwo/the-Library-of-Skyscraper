import { useState } from "react";
import { Preview, usePreview } from "./Preview";
import type { Project, Rollback, Seat, State } from "./api";
import { editorProject, type SavedProject } from "./project";
import { readProject, useProject } from "./useProject";
import { useSeasonRead } from "./useSeasonRead";
import { selectStyle, Versions } from "./Versions";
import { taskExample } from "./tasks/example";
import { teamExample } from "./teamExample";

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
  const [inTeam, setInTeam] = useState(false);
  const personal = useProject(seat, initial);
  const team = useProject(seat, teamExample, "team");
  const { project, draft, file, setFile, edit, replace, error } =
    inTeam ? team : personal;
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
            if (inTeam) setInTeam(false);
            else setHistory(!history);
          }}
        >
          {inTeam && personal.draft
            ? "返回草稿"
            : inTeam || history ? "返回编辑" : "版本历史"}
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
              personal.deployed(next, true);
              setHistory(false);
            }
          }}
        />
      ) : (
        <>
          <div className="sc-row sq-samples">
            <b>
              {inTeam ? "队伍协作" : entry} {!inTeam && draft && "· 草稿"}
            </b>
            <button disabled={disabled || !draft} onClick={() => take()}>
              {inTeam ? "还原示例" : "还原"}
            </button>
            {inTeam ? (
              <small>单独保存，不覆盖原草稿</small>
            ) : (
              <>
                <button
                  disabled={disabled}
                  onClick={() => take(editorProject(null))}
                >
                  采集示例
                </button>
                <button
                  disabled={disabled}
                  onClick={() => {
                    clearReceipt();
                    setInTeam(true);
                  }}
                >
                  协作示例
                </button>
              </>
            )}
            {!inTeam && tasksEnabled && (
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
            {inTeam && "研读用 study 单独提交，同一人本刻不再提交其他指令。"}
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
                if (await publish(project)) personal.deployed(project, inTeam);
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
