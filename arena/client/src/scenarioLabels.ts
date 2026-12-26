import type { BuildingKind, Snapshot, TaskKind } from "./types.ts";

export const taskNames: Record<TaskKind, string> = {
  gather: "采集运输", build: "施工", guard: "驻守房间", return: "返回据点",
};
export const buildingNames: Record<BuildingKind, string> = {
  warehouse: "前线仓库", tower: "防御塔", catalog: "目标建筑",
};
export const objectiveLabels = {
  score: "目标得分", ticks: "有效驻守步数", defend: "守住目标建筑", capture: "占领房间",
};

// Older servers and recordings supply Chinese text. Translate only for display.
export function scenarioText(text: string) {
  return text.replaceAll("星砂编目台", "星砂书库")
    .replaceAll("编目台", buildingNames.catalog)
    .replaceAll("已编目", "已占领")
    .replaceAll("编目暂停", "暂停得分")
    .replace(/编目完成|完成编目/g, "目标达成")
    .replace(/编目(\d+)完成/g, `${objectiveLabels.score}达到 $1 分`)
    .replace(/编目(\d+)：/g, `${objectiveLabels.score}达到 $1 分：`)
    .replace(/编目(得分|分|进度|(?=不足))/g, objectiveLabels.score);
}

export function roomLabel(snapshot: Snapshot | null | undefined, id: string, fallback = id) {
  return scenarioText(snapshot?.rooms.find(room => room.id === id)?.name ?? fallback);
}

const reasons: Record<string, string> = {
  "actor downed": "角色倒地，任务停止",
  "low HP; returning to base for recovery": "生命低于阈值，正在返回据点恢复",
  "resources exhausted or cargo full": "资源耗尽或负重已满",
  "clear visible guardians before construction": "先由护卫清除房间守卫",
  "building complete": "建筑已完成，可安排驻守或其他任务",
  "catalog must be built at objective room-3": "请在目标书库施工",
  "catalog not built": `尚未建成${buildingNames.catalog}`,
  "catalog destroyed": `${buildingNames.catalog}已被摧毁`,
  "enemies present": "敌人仍在场，暂停得分",
  "no living allied actor present": "需要存活队员驻守",
};
export function reasonName(value: string | null | undefined) {
  if (!value) return "";
  const materials = /^need (\d+) deposited materials$/.exec(value);
  return (
    reasons[value] ?? (materials ? `需要 ${materials[1]} 已入库建材` : scenarioText(value))
  );
}
