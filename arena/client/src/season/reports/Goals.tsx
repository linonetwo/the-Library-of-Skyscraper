import { CircleCheck, Flag } from "lucide-react";
import { phases, type Season } from "../api";
import { currentObjective, progress, type Objective } from "./objectives";
import { reward, type Ledger } from "./ledger";

type Props = { goals: Objective[]; season: Season; ledger?: Ledger };

function Goal({
  goal,
  tick,
  ledger,
}: {
  goal: Objective;
  tick: number;
  ledger?: Ledger;
}) {
  const { detail, amount, remaining } = progress(goal, tick);
  const done = goal.state === "completed";
  const event = reward(goal, ledger);
  const status = {
    active: `剩 ${remaining} 拍`,
    completed: "已完成",
    expired: "已过期",
    available: `第 ${goal.startsAtTick} 拍开始`,
  }[goal.state];
  return (
    <div className="so-goal" data-complete={done}>
      <div className="sr-heading">
        <strong>
          {done ? <CircleCheck /> : <Flag />}
          {phases[goal.phase]} · {detail}
        </strong>
        <small>{status}</small>
      </div>
      {goal.state === "active" && (
        <progress
          value={amount}
          max={goal.progressRequired}
          aria-label="阶段进度"
        />
      )}
      {done ? (
        <details>
          <summary>
            {goal.completedAtTick != null &&
              `第 ${goal.completedAtTick} 拍完成 · `}
            已计 {event?.amount ?? goal.scoreValue} 分
          </summary>
          {event && <small>计分记录 · 第 {event.tick} 拍 · 目标完成奖励</small>}
          {!event && !!ledger?.droppedEvents && (
            <small>这笔奖励不在最近记录中。</small>
          )}
          {goal.rewardEventId && (
            <small>
              完成凭据：<code>{goal.rewardEventId}</code>
            </small>
          )}
        </details>
      ) : (
        goal.state !== "expired" && (
          <small>
            完成奖励 {goal.scoreValue} 分 · {goal.startsAtTick} 至{" "}
            {goal.expiresAtTick - 1} 拍
          </small>
        )
      )}
    </div>
  );
}

export function Goals({ goals, season, ledger }: Props) {
  const current = currentObjective(goals, season);
  const others = goals.filter((g) => g !== current);
  const item = (goal: Objective) => (
    <Goal key={goal.phase} goal={goal} tick={season.tick} ledger={ledger} />
  );
  return (
    <>
      {current && item(current)}
      {!!others.length &&
        (current ? (
          <details>
            <summary>
              其他阶段目标{" "}
              <small>
                已完成 {goals.filter((o) => o.state === "completed").length}/
                {goals.length}
              </small>
            </summary>
            {others.map(item)}
          </details>
        ) : (
          others.map(item)
        ))}
    </>
  );
}
