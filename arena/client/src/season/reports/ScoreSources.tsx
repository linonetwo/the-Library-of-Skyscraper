import { coordinates, phases } from "../api";
import { roleNames } from "../../roleTerms";
import { sources, type Ledger, type Points } from "./ledger";

const keys = Object.keys(sources) as (keyof Points)[];

function entity(id: string, owner: string) {
  const role = id.slice(owner.length + 1);
  if (id.startsWith(`${owner}-`) && Object.hasOwn(roleNames, role))
    return roleNames[role as keyof typeof roleNames];
  return coordinates(id);
}

export function PointsLine({ points }: { points?: Points }) {
  if (!points) return null;
  return (
    <div className="so-points">
      {keys.map((key) => (
        <span key={key}>
          {sources[key][0]}
          <b>{points[key] ?? 0}</b>
        </span>
      ))}
    </div>
  );
}

export function ScoreSources({ ledger }: { ledger: Ledger }) {
  const { bySource, priorScore, trackedFromTick, events, droppedEvents } =
    ledger;
  return (
    <>
      <PointsLine points={bySource} />
      {priorScore > 0 && (
        <small>另有 {priorScore} 分在开始记录前获得，已含在总分中。</small>
      )}
      <details>
        <summary>
          计分来源与说明<small>最近 {events.length} 笔</small>
        </summary>
        {keys.map((key) => (
          <p key={key}>
            <b>{sources[key][0]}</b> · {sources[key][1]}
          </p>
        ))}
        {trackedFromTick != null && (
          <small>
            从第 {trackedFromTick} 拍开始记录。
            {droppedEvents > 0 &&
              `更早 ${droppedEvents} 笔已计入分项，不在下列记录内。`}
          </small>
        )}
        {[...events].reverse().map((e) => (
          <div className="sr-heading so-event" key={e.eventId}>
            <small>
              {phases[e.phase]} · 第 {e.tick} 拍
            </small>
            <span>
              {sources[e.source][0]} {e.entityId && entity(e.entityId, e.playerId)}
            </span>
            <b>+{e.amount}</b>
          </div>
        ))}
      </details>
    </>
  );
}
