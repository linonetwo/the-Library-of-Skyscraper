import { coordinates, type Seat, type State } from "../api";
import { Scorecard, Stats } from "./Scorecard";
import { Timeline } from "./Timeline";
import { eventGroups } from "./eventGroups";
import { ReportScroll } from "./ReportScroll";
import { english } from "../language";
import "./reports.css";

const tabs = ["事件", "阶段分项", "决策轨迹"] as const;
export type ReportTab = (typeof tabs)[number];
const labels = english
  ? { 事件: "Events", 阶段分项: "Scores", 决策轨迹: "Trace" }
  : { 事件: "事件", 阶段分项: "阶段分项", 决策轨迹: "决策轨迹" };

function EventLog({ events }: Pick<State, "events">) {
  if (!events.length) return <p>{english ? "No events yet" : "暂无战报"}</p>;
  const groups = eventGroups(events);
  return groups.map((group, index) => {
    const first = group[0];
    const last = group[group.length - 1];
    const key = `${last.tick}-${groups.length - index}`;
    const rows = group.map((event, i) => (
      <p key={i}>
        <b>#{event.tick}</b> {coordinates(event.message)}
      </p>
    ));
    if (group.length === 1) return <div key={key}>{rows}</div>;
    return (
      <details className="sr-run" key={key}>
        <summary>
          <b>
            #{first.tick}–#{last.tick} · ×{group.length}
          </b>{" "}
          {english ? "Original entries" : "查看原条目"}
          <p>{coordinates(first.message)}</p>
        </summary>
        {rows}
      </details>
    );
  });
}
export function BattleReport({
  seat,
  state,
  tab,
  setTab,
}: {
  seat: Seat;
  state: State;
  tab: ReportTab;
  setTab: (next: ReportTab) => void;
}) {
  return (
    <>
      <div className="sc-row sr-tabs">
        {tabs.map((name) => (
          <button
            key={name}
            aria-label={labels[name]}
            aria-pressed={tab === name}
            onClick={() => setTab(name)}
          >
            {!english && name !== "事件" ? (
              <span>
                <span className="sr-long">{name.slice(0, 2)}</span>
                {name.slice(2)}
              </span>
            ) : (
              labels[name]
            )}
          </button>
        ))}
      </div>
      <ReportScroll key={tab} label={labels[tab]}>
        {tab === "事件" && (
          <>
            {state.report && <Stats stats={state.report} />}
            <EventLog events={state.events} />
          </>
        )}
        {tab === "阶段分项" && (
          <Scorecard
            seat={seat}
            live={state}
            key={state.objectives?.map((o) => o.state).join("/")}
          />
        )}
        {tab === "决策轨迹" && <Timeline seat={seat} actors={state.actors} />}
      </ReportScroll>
    </>
  );
}
