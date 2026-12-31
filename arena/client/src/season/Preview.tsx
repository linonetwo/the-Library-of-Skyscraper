import { useState } from "react";
import {
  actorName,
  endpoint,
  presets,
  request,
  RequestError,
  type Project,
  type Seat,
  type State,
} from "./api";
import { compareOrders, type Comparison, type Side } from "./compareOrders";
import { TaskPreview } from "./tasks/TaskQueue";
import "./preview.css";

type Trial = { data?: Comparison; error?: string };
export function usePreview(seat: Seat, project: Project) {
  const [trial, setTrial] = useState<Trial>();
  async function run() {
    const pending = {};
    setTrial(pending);
    // Discard late responses after returning to edit or starting another trial.
    function finish(result: Trial) {
      setTrial((current) => (current === pending ? result : current));
    }
    try {
      const data = await request<Comparison>(
        endpoint(seat.seasonId) + "/scripts/preview",
        seat,
        project,
      );
      finish({ data });
    } catch (e) {
      const reason =
        e instanceof RequestError && e.status === 422 ? "编译失败" : "试跑失败";
      finish({ error: `${reason} · ${(e as Error).message}` });
    }
  }
  return { trial, run, close: () => setTrial(undefined) };
}

function source(side: Side) {
  return side.preset
    ? presets[side.preset]
    : `${side.sourceHash?.slice(0, 10)} · ${side.memoryBytes} B`;
}

export function Preview({
  trial,
  actors,
  close,
  run,
  settled,
}: {
  trial: Trial;
  actors: State["actors"];
  close: () => void;
  run: () => void;
  settled: boolean;
}) {
  const { data, error } = trial;
  return (
    <>
      <div className="sc-row">
        <b>试跑对比{data && ` · 第 ${data.tick} 拍`}</b>
        <button onClick={close}>返回编辑</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">正在同一拍试跑…</p>}
      {data && (
        <>
          {data.active.error && (
            <p role="alert">线上运行错误：{data.active.error}</p>
          )}
          {data.draft.error && (
            <p role="alert">草稿运行错误：{data.draft.error}</p>
          )}
          <div className="sp-orders">
            <small>成员</small>
            <span>
              线上<small>{source(data.active)}</small>
            </span>
            <span>
              草稿<small>{source(data.draft)}</small>
            </span>
            {compareOrders(data).map((row) => {
              const actor = actors.find((a) => a.id === row.id);
              return (
                <div key={row.id} className={row.changed ? "changed" : ""}>
                  <span>{actor ? actorName(actor) : row.id}</span>
                  <span>{row.online}</span>
                  <span>
                    {row.candidate}
                    {row.changed && <b> · 变化</b>}
                  </span>
                </div>
              );
            })}
          </div>
          {!data.active.error &&
            !data.draft.error &&
            !Object.keys(data.draft.orders ?? {}).length && (
              <p>本拍没有存活成员。</p>
            )}
          <TaskPreview
            active={data.active.tasks}
            draft={data.draft.tasks}
            actors={actors}
          />
          <small>只试跑本拍，不发布、不写入。实际结果请查战报。</small>
        </>
      )}
      {(data || error) && (
        <button className="sc-gold" disabled={settled} onClick={run}>
          再试一次
        </button>
      )}
    </>
  );
}
