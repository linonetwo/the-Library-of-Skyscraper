import { actorName, coordinates, kinds, type State } from "../api";
import { action, reasons } from "../reports/decisions";
import {
  byPriority,
  statuses,
  taskComparison,
  type TaskView,
  type TaskQueueView,
} from "./queue";
import "./tasks.css";

function status(task: TaskView) {
  const reason = task.blockedReason;
  if (!reason) return statuses[task.status];
  const text =
    reason === "noStock"
      ? "未发现可采材料"
      : Object.hasOwn(reasons, reason)
        ? reasons[reason]
        : reason;
  return `${statuses[task.status]} · ${text}`;
}

export function TaskQueue({
  state,
  locate,
  example,
}: {
  state: State;
  locate: (id: string) => void;
  example: () => void;
}) {
  if (!state.tasks) return null;
  const items = byPriority(state.tasks);
  return (
    <div className="sq-list">
      <small>状态和原因由程序填写。实际行动请查战报「决策轨迹」。</small>
      {!state.script && items.length > 0 && (
        <b>当前为预制策略，保留的计划不会自动执行。</b>
      )}
      {!items.length && <p>暂无任务。可试跑采集到交付的任务示例。</p>}
      {items.map((task) => {
        const actor = state.actors.find(
          (a) => a.id === task.actorId && a.owner === state.player.id,
        );
        const room = state.rooms.find((r) => r.id === task.roomId);
        return (
          <article key={task.id}>
            <div className="sc-row">
              <b>
                {action({ type: task.kind })} · 优先级 {task.priority}
              </b>
              <span className={task.status === "blocked" ? "sr-blocked" : ""}>
                {status(task)}
              </span>
            </div>
            <div className="sc-row">
              <button
                disabled={
                  !actor || !state.rooms.some((r) => r.id === actor.roomId)
                }
                onClick={() => actor && locate(actor.roomId)}
              >
                执行者 · {actor ? actorName(actor) : task.actorId}
              </button>
              <button disabled={!room} onClick={() => locate(task.roomId)}>
                {room ? `目标 · ${kinds[room.kind]}` : "视野外"}{" "}
                {coordinates(task.roomId)}
              </button>
            </div>
            <details>
              <summary>
                第 {task.updatedAtTick} 拍 ·{" "}
                {state.script?.sourceHash === task.sourceHash ? "当前" : "其他"}
                脚本 {task.sourceHash.slice(0, 8)}
              </summary>
              <small>任务编号 · {task.id}</small>
              <code>{task.sourceHash}</code>
            </details>
          </article>
        );
      })}
      <button onClick={example}>打开规则编辑</button>
      <small>在编辑器选择「任务示例」可查看采集与交付的分工脚本。</small>
    </div>
  );
}

export function TaskPreview({
  active,
  draft,
  actors,
}: {
  active?: TaskQueueView;
  draft?: TaskQueueView;
  actors: State["actors"];
}) {
  if (!active || !draft || !(active.items.length || draft.items.length))
    return null;
  function describe(task?: TaskView) {
    if (!task) return "无此任务";
    const actor = actors.find((a) => a.id === task.actorId);
    return `${actor ? actorName(actor) : task.actorId} → ${action({ type: task.kind, roomId: task.roomId })} · 优先级 ${task.priority} · ${status(task)}`;
  }
  return (
    <details className="sq-list">
      <summary>
        本拍任务 · 线上 {active.items.length} / 草稿 {draft.items.length}
      </summary>
      <small>试跑后的队列，不写入。状态由程序填写。</small>
      {taskComparison(active, draft).map(({ id, before, after }) => {
        return (
          <article key={id}>
            <b>{id}</b>
            <small>线上　{describe(before)}</small>
            <span>草稿　{describe(after)}</span>
          </article>
        );
      })}
    </details>
  );
}
