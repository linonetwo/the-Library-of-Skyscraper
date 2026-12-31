import type { TaskQueueView, TaskView } from "../../../../script-sdk/src/views";

export type { TaskQueueView, TaskView };

export const statuses = {
  queued: "排队中",
  running: "执行中",
  blocked: "受阻",
  completed: "已完成",
  failed: "失败",
  cancelled: "已取消",
} satisfies Record<TaskView["status"], string>;

// The authority supplies id order. Preserve it for ties without mutating a snapshot.
export function byPriority(queue: TaskQueueView) {
  return [...queue.items].sort((a, b) => b.priority - a.priority);
}

export function taskComparison(active: TaskQueueView, draft: TaskQueueView) {
  const online = new Map(active.items.map((task) => [task.id, task]));
  const rows = byPriority(draft).map((task) => {
    const before = online.get(task.id);
    online.delete(task.id);
    return { id: task.id, before, after: task };
  });
  return [
    ...rows,
    ...byPriority({ items: [...online.values()] }).map((before) => ({
      id: before.id,
      before,
      after: undefined,
    })),
  ];
}
