import { useState } from "react";
import type { Project, Room, Seat, State } from "../api";
import { Preview, usePreview } from "../Preview";
import type { SavedProject } from "../project";
import { Timeline } from "../reports/Timeline";
import { useSeasonRead } from "../useSeasonRead";
import { DutyPicker } from "./DutyPicker";
import { defaults, readDuties, template, type Duties } from "./template";
import "./duties.css";

export function Assignments({
  seat,
  squad,
  script,
  room,
  phase,
  busy,
  publish,
  clearReceipt,
}: {
  seat: Seat;
  squad: State["actors"];
  script: State["script"];
  room?: Room;
  phase: State["season"]["phase"];
  busy: boolean;
  publish: (project: Project) => Promise<boolean>;
  clearReceipt: () => void;
}) {
  const { data, error, reload } = useSeasonRead<SavedProject | null>(
    seat,
    script ? "/scripts" : undefined,
  );
  const active = readDuties(data);
  const [draft, setDraft] = useState<Duties>();
  const [history, setHistory] = useState(false);
  const jobs = draft ?? active ?? defaults;
  const project = template(jobs);
  const preview = usePreview(seat, project);
  const settled = phase === "settled";
  const changed = !active || project.files["main.ts"] !== data?.files["main.ts"];
  function edit(next: Duties) {
    clearReceipt();
    setDraft(next);
  }
  if (history)
    return (
      <>
        <div className="sc-row">
          <b>决策轨迹</b>
          <button onClick={() => setHistory(false)}>返回分工</button>
        </div>
        <Timeline seat={seat} actors={squad} current={script} />
      </>
    );
  if (error)
    return (
      <>
        <p role="alert">{error.message}</p>
        <button onClick={reload}>重试</button>
      </>
    );
  if (script && data === undefined) return <p>读取线上规则…</p>;
  if (preview.trial)
    return <Preview {...preview} trial={preview.trial} actors={squad} settled={settled} />;
  return (
    <>
      <div className="sc-row">
        <span>
          线上 · <b>{active ? "小队分工" : script ? "自定义 TS" : "预制策略"}</b>
        </span>
        <button disabled={busy} onClick={() => setHistory(true)}>
          决策轨迹
        </button>
      </div>
      <DutyPicker
        jobs={jobs}
        changed={changed}
        busy={busy}
        room={room}
        conflict={phase === "conflict"}
        edit={edit}
      />
      <small>
        发布为 TS，替换当前策略并暂停预制研读。「规则」中保留源码、历史和本地草稿。
      </small>
      <div className="sp-actions">
        <button
          disabled={busy || settled}
          onClick={() => {
            clearReceipt();
            void preview.run();
          }}
        >
          试跑对比
        </button>
        <button
          className="sc-gold"
          disabled={busy || settled || !changed}
          onClick={() => {
            if (window.confirm("发布分工并替换当前策略？下一拍生效。")) void publish(project);
          }}
        >
          {settled ? "已结算" : busy ? "发布中…" : "发布分工"}
        </button>
      </div>
    </>
  );
}
