import {
  activity,
  actorName,
  coordinates,
  phases,
  techNames,
  type State,
} from "../api";
import { ruleName } from "./score";
import { action, reasons, type Frame, type Decision } from "./decisions";

function snapshot(value: Decision["before"]) {
  const pos = value.hallPosition;
  const location = pos
    ? `厅内 ${pos.x / 1000}, ${pos.y / 1000} · 高 ${pos.z / 1000} m`
    : coordinates(value.roomId);
  return `${location} · ${activity[value.state] ?? value.state} · 生命 ${value.hp} · 携带 ${value.cargo}${value.reviveAt == null ? "" : ` · 第 ${value.reviveAt} 拍复活`}`;
}

export function DecisionFrame({
  frame,
  actors,
}: {
  frame: Frame;
  actors: State["actors"];
}) {
  const { source, scoreBefore, scoreAfter, scoreDelta } = frame;
  const plan = source.kind === "preset" ? source.plan : null;
  return (
    <>
      <div className="sr-heading">
        <b>
          {phases[frame.phase]}
          {frame.settled && " · 结算"}
        </b>
        <span>
          全队积分 {scoreBefore} → {scoreAfter}（{scoreDelta > 0 ? "+" : ""}
          {scoreDelta}）
        </span>
      </div>
      <small>
        {ruleName(source.kind === "preset" ? source.plan : source)}
        {plan?.target && ` · ${coordinates(plan.target)}`}
        {plan?.study && ` · 研读${techNames[plan.study]}`}
      </small>
      {frame.failure && <p role="alert">脚本失败：{frame.failure}</p>}
      {frame.taskChanges && (
        <small>
          队列变动 · 写入 {frame.taskChanges.upserted}（其中标记受阻{" "}
          {frame.taskChanges.blocked}）· 移除 {frame.taskChanges.removed}
        </small>
      )}
      {frame.actors.map((d) => {
        const actor = actors.find((a) => a.id === d.actorId);
        return (
          <div className="sr-decision" key={d.actorId}>
            <div className="sr-heading">
              <b>
                {actor ? actorName(actor) : d.actorId} · {action(d.intent)}
              </b>
              {d.priority != null && <small>优先级 {d.priority}</small>}
            </div>
            {d.blockedReason && (
              <span className="sr-blocked">
                受阻 · {reasons[d.blockedReason] ?? d.blockedReason}
              </span>
            )}
            <small>前　{snapshot(d.before)}</small>
            {d.hpAfterCombat !== d.before.hp && (
              <small>战斗后生命 {d.hpAfterCombat}</small>
            )}
            <small>后　{snapshot(d.after)}</small>
          </div>
        );
      })}
    </>
  );
}
