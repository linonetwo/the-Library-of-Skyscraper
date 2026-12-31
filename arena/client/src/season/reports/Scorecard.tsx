import { RefreshCw } from "lucide-react";
import { phases, RequestError, type Seat, type State } from "../api";
import { useSeasonRead } from "../useSeasonRead";
import { phaseScores, ruleName, type Report } from "./score";

export function Stats({ stats }: { stats: NonNullable<State["report"]> }) {
  return (
    <p className="sr-stats">
      <span>交付 {stats.delivered}</span>
      <span>占领 {stats.captures}</span>
      <span>击倒 {stats.defeats}</span>
      <span>控制得分 {stats.controlScore}</span>
    </p>
  );
}

export function Scorecard({ seat }: { seat: Seat }) {
  const { data, error, reload } = useSeasonRead<Report>(seat, "/report");
  if (error) {
    const status = error instanceof RequestError && error.status;
    return (
      <>
        <p role="alert">
          {status === 401
            ? "此席位授权已失效。"
            : status === 404
              ? "暂未找到这场战报。"
              : error.message}
        </p>
        <button onClick={reload}>重试</button>
      </>
    );
  }
  if (!data) return <p>读取战报中…</p>;
  const { season, breakdown, score, rank, materials, rule } = data;
  const rows = phaseScores(data);
  return (
    <div className="sr-card">
      <div className="sr-heading">
        <div>
          <strong>
            第 {rank} 名 · {score} 分
          </strong>
          <small>
            {phases[season.phase]} · 第 {season.tick} 拍 · 材料 {materials}
          </small>
        </div>
        {season.phase !== "settled" && (
          <button aria-label="刷新分项" onClick={reload}>
            <RefreshCw />
          </button>
        )}
      </div>
      <div className="sr-points">
        <span>
          交付 <b>{breakdown.deliveries}</b>
        </span>
        <span>
          控制 <b>{breakdown.control}</b>
        </span>
        <span>
          战斗 <b>{breakdown.combat}</b>
        </span>
      </div>
      <Stats stats={data.report} />
      <small>{ruleName(rule)}</small>
      {rows.length ? (
        rows.map((row) => (
          <details key={row.phase} open={row.phase === season.phase}>
            <summary>
              {phases[row.phase]} · {row.cumulative ? "累计 " : ""}
              {row.score} 分 <small>截至第 {row.throughTick} 拍</small>
            </summary>
            <Stats stats={row.report} />
            <small>
              材料 {row.materials} · {ruleName(row.rule)}
            </small>
            {row.cumulative && (
              <small>缺少上一阶段记录，显示截至此拍的累计值。</small>
            )}
          </details>
        ))
      ) : (
        <small>没有阶段记录</small>
      )}
    </div>
  );
}
