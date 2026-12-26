import { objectiveLabels } from "./scenarioLabels.ts";
export const taskStatusNames = {
  queued: "待执行", running: "进行中", blocked: "等待条件",
  completed: "已完成", failed: "失败", cancelled: "已取消",
};
export const taskKindNames = {
  run: "疾跑计划", jump: "跃桥计划", climb: "攀梯计划", move: "前往", gather: "采集", deliver: "入库", build: "建造", attack: "攻击", capture: objectiveLabels.capture, repair: "维修", claim: "争夺", cast: "施印",
};
