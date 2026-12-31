import { CircleCheck, Flag } from "lucide-react";
import type { State } from "../api";
import { currentObjective, progress } from "./objectives";

export function ObjectiveHUD({
  state,
  open,
  busy,
}: {
  state: State;
  open: () => void;
  busy: boolean;
}) {
  const goal = currentObjective(state.objectives, state.season);
  if (!goal) return null;
  const { name, count, amount, remaining } = progress(goal, state.season.tick);
  const done = goal.state === "completed";
  return (
    <button
      className="so-hud"
      data-complete={done}
      disabled={busy}
      onClick={open}
      aria-label={`阶段目标：${name} ${count}，${done ? "已完成，" : ""}剩 ${remaining} 拍，查看战报`}
    >
      {done ? <CircleCheck aria-hidden /> : <Flag aria-hidden />}
      <strong>
        {name}　{count}
      </strong>
      <small>
        {done ? "已完成 · " : ""}剩 {remaining} 拍
      </small>
      <progress
        aria-label="目标进度"
        max={goal.progressRequired}
        value={amount}
      />
    </button>
  );
}
