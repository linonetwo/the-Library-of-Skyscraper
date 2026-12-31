import { RefreshCw } from "lucide-react";
import { ScriptHistory } from "./ScriptHistory";
import { english } from "../language";
import { phases, RequestError, type Seat, type State } from "../api";
import { useSeasonRead } from "../useSeasonRead";
import { phaseScores, ruleName, type Report } from "./score";
import { Goals } from "./Goals";
import { SeatReceipt } from "./Receipt";
import { PointsLine, ScoreSources } from "./ScoreSources";

export function Stats({
  stats,
  showControl = true,
}: {
  stats: NonNullable<State["report"]>;
  showControl?: boolean;
}) {
  return (
    <p className="sr-stats">
      <span>
        {english ? "Delivered" : "交付量"} {stats.delivered}
      </span>
      <span>
        {english ? "Captured" : "占领"} {stats.captures}
      </span>
      <span>
        {english ? "KOs" : "击倒"} {stats.defeats}
      </span>
      {showControl && (
        <span>
          {english ? "Control" : "控制得分"} {stats.controlScore}
        </span>
      )}
    </p>
  );
}

export function Scorecard({ seat, live }: { seat: Seat; live?: State }) {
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
  if (data.season.id !== seat.seasonId || data.playerId !== seat.playerId)
    return (
      <>
        <p role="alert">战报与当前席位不符，请重新读取。</p>
        <button onClick={reload}>重试</button>
      </>
    );
  const { season, breakdown, score, rank, materials, rule, scoreLedger } = data;
  const snapshot =
    live && live.season.tick > season.tick && live.objectives ? live : data;
  const rows = phaseScores(data);
  return (
    <div className="sr-card">
      <div className="sr-heading">
        <div>
          <strong>
            第 {rank} 名 · {score} 分
          </strong>
          <small>
            {phases[season.phase]} · 截至第 {season.tick} 拍 · 材料 {materials}
          </small>
        </div>
        {season.phase !== "settled" && (
          <button aria-label="刷新分项" onClick={reload}>
            <RefreshCw />
          </button>
        )}
      </div>
      {season.phase === "settled" && <SeatReceipt seat={seat} />}
      {!!snapshot.objectives?.length && (
        <Goals
          goals={snapshot.objectives}
          season={snapshot.season}
          ledger={scoreLedger}
        />
      )}
      {scoreLedger ? (
        <ScoreSources ledger={scoreLedger} />
      ) : (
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
          {breakdown.objective != null && (
            <span>
              目标 <b>{breakdown.objective}</b>
            </span>
          )}
        </div>
      )}
      {!scoreLedger && <Stats stats={data.report} />}
      <small>{ruleName(rule)}</small>
      <ScriptHistory health={data.scriptHealth} />
      {rows.length ? (
        rows.map((row) => (
          <details
            key={row.phase}
            open={!scoreLedger && row.phase === season.phase}
          >
            <summary>
              {phases[row.phase]} · {row.cumulative ? "累计 " : ""}
              {row.score} 分 <small>截至第 {row.throughTick} 拍</small>
            </summary>
            {row.points && (
              <>
                <PointsLine points={row.points} />
                {scoreLedger && scoreLedger.priorScore > 0 && (
                  <small>分项仅含开始记录后的得分。</small>
                )}
              </>
            )}
            <Stats stats={row.report} showControl={!row.points} />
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
