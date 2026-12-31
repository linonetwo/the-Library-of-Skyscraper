import { coordinates, type Seat, type State } from "../api";
import { Scorecard, Stats } from "./Scorecard";
import { Timeline } from "./Timeline";
import "./reports.css";

const tabs = ["事件", "阶段分项", "决策轨迹"] as const;
export type ReportTab = (typeof tabs)[number];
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
            aria-pressed={tab === name}
            onClick={() => setTab(name)}
          >
            {name}
          </button>
        ))}
      </div>
      {tab === "事件" && (
        <>
          {state.report && <Stats stats={state.report} />}
          {state.events.length
            ? [...state.events].reverse().map((e, i) => (
                <p key={i}>
                  <b>#{e.tick}</b> {coordinates(e.message)}
                </p>
              ))
            : "暂无战报"}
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
    </>
  );
}
