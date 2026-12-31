import { useState } from "react";
import { RefreshCw } from "lucide-react";
import type { Seat, State } from "../api";
import { DecisionFrame } from "./DecisionFrame";
import { useTimeline } from "./useTimeline";
import { FacilityLog } from "../facilities/FacilityLog";
import { hasFacilities } from "../facilities/ledger";

export function Timeline({
  seat,
  actors,
  current,
}: {
  seat: Seat;
  actors: State["actors"];
  current?: State["script"];
}) {
  const { page, index, setIndex, refresh, error, retry } = useTimeline(seat);
  const [tick, setTick] = useState<number>();
  const frame = page?.frames.find((f) => f.tick === tick) ?? page?.frames[0];
  return (
    <div className="sr-card">
      <div className="sr-pager">
        <button
          disabled={!page || page.nextBeforeTick == null}
          onClick={() => setIndex(index + 1)}
        >
          更早
        </button>
        <select
          aria-label="决策拍"
          disabled={!frame}
          value={frame?.tick ?? ""}
          onChange={(e) => setTick(Number(e.target.value))}
        >
          {page?.frames.map((f) => (
            <option key={f.tick} value={f.tick}>
              第 {f.tick} 拍
              {hasFacilities(f) && " · 设施"}
              {f.failure
                ? " · 失败"
                : f.actors.some((a) => a.blockedReason)
                  ? " · 受阻"
                  : ""}
            </option>
          ))}
        </select>
        <button disabled={!index} onClick={() => setIndex(index - 1)}>
          较新
        </button>
        <button
          onClick={() => {
            setTick(undefined);
            refresh();
          }}
          aria-label="刷新至最新一拍"
        >
          <RefreshCw />
        </button>
      </div>
      {current && frame && (
        <small>
          {frame.source.kind === "script" &&
          frame.source.sourceHash === current.sourceHash &&
          frame.source.publishedAtTick === current.publishedAtTick
            ? "本拍使用当前发布版本"
            : "本拍使用其他策略，可刷新查看最新一拍。"}
        </small>
      )}
      {error ? (
        <>
          <p role="alert">{error}</p>
          <button onClick={retry}>重试</button>
        </>
      ) : !page ? (
        <p>读取轨迹中…</p>
      ) : frame ? (
        <>
          <FacilityLog frame={frame} actors={actors} playerId={seat.playerId} />
          <DecisionFrame frame={frame} actors={actors} />
        </>
      ) : (
        <p>暂无已完成的决策。</p>
      )}
      {!!page?.gaps.length && (
        <small>
          缺失记录：
          {page.gaps
            .map((g) =>
              g.fromTick == null
                ? `第 ${g.toTick} 拍以前`
                : `第 ${g.fromTick}–${g.toTick - 1} 拍`,
            )
            .join("、")}
        </small>
      )}
    </div>
  );
}
