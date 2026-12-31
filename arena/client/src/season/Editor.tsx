import { useState } from "react";
import { pveText } from "./pve";
import { Preview, usePreview } from "./Preview";
import type { Project, Rollback, Seat, State } from "./api";
import { editorProject, type SavedProject } from "./project";
import { readProject, useProject } from "./useProject";
import { useSeasonRead } from "./useSeasonRead";
import { selectStyle, Versions } from "./Versions";
import { taskExample } from "./tasks/example";
import { teamExample } from "./teamExample";
import escortSource from "../../../script-sdk/examples/season-resource.ts?raw";

const escortExample: Project = {
  entry: "main.ts",
  files: { "main.ts": escortSource },
};

type Props = {
  startEscort: boolean;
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
  startEscort,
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
  const text = pveText();
  const [confirmEscort, setConfirmEscort] = useState(startEscort);
  const [sample, setSample] = useState<"team" | "escort" | null>(null);
  const personal = useProject(seat, initial);
  const team = useProject(seat, teamExample, "team");
  const escort = useProject(seat, escortExample, "escort");
  const examples = { team, escort };
  const { project, draft, file, setFile, edit, replace, error } = sample
    ? examples[sample]
    : personal;
  const { entry, files } = project;
  const preview = usePreview(seat, project);
  if (confirmEscort)
    return (
      <>
        <strong>{text.escort}</strong>
        <p>{text.purpose}</p>
        <p>{text.separate}</p>
        {personal.error && <p role="alert">{personal.error}</p>}
        <button disabled={disabled} onClick={() => setConfirmEscort(false)}>
          {text.cancel}
        </button>
        <button
          className="sc-gold"
          disabled={disabled}
          onClick={() => {
            if (!personal.preserve()) return;
            setSample("escort");
            setConfirmEscort(false);
          }}
        >
          {text.open}
        </button>
      </>
    );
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
    if (draft && !window.confirm(text.replace)) return;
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
            if (sample) setSample(null);
            else setHistory(!history);
          }}
        >
          {sample && personal.draft
            ? "返回草稿"
            : sample || history
              ? "返回编辑"
              : "版本历史"}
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
            if (personal.preserve() && (await publish({ sourceHash }))) {
              personal.deployed(next, true);
              setHistory(false);
            }
          }}
        />
      ) : (
        <>
          <div className="sc-row sq-samples">
            <b>
              {sample === "escort" ? text.escort : sample ? "队伍协作" : entry}
              {!sample && draft && " · 草稿"}
            </b>
            <button disabled={disabled || !draft} onClick={() => take()}>
              {sample ? "还原示例" : "还原"}
            </button>
            {sample ? (
              <small>{text.separate}</small>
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
                    if (
                      !window.confirm(text.switchTeam) ||
                      !personal.preserve()
                    )
                      return;
                    clearReceipt();
                    setSample("team");
                  }}
                >
                  协作示例
                </button>
              </>
            )}
            {!sample && tasksEnabled && (
              <button disabled={disabled} onClick={() => take(taskExample())}>
                任务示例
              </button>
            )}
          </div>
          {sample === "escort" && <small>{text.purpose}</small>}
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
            {sample === "team" &&
              "研读用 study 单独提交，同一人本刻不再提交其他指令。"}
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
                if (await publish(project))
                  personal.deployed(project, !!sample);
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
