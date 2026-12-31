import type { Project } from "../api";
import { defaults, template } from "../duties/template.ts";

// Keep the original two-file duties template and its exact-match detection intact.
export function taskExample(): Project {
  const { files } = template(defaults);
  return {
    entry: "main.ts",
    files: {
      "main.ts": `import type { RuleContext, RuleDecisionResult, TaskDraft } from "@skyscraper/arena-script-sdk";
import { decide as duties } from "./duties";

// 沿用三人分工，给采集员记一条跨拍的采运任务。
// 任务只记录计划；移动、采集和交付仍要由 intents 下令。
export function decide(ctx: RuleContext): RuleDecisionResult {
  const { intents } = duties(ctx);
  const actor = ctx.squad.actors.find(a => a.role === "gatherer");
  if (!actor) return { intents };
  const actorId = actor.id, id = "supply:" + actorId;
  const { home } = ctx.player as RuleContext["player"] & { home: string };
  const before = ctx.tasks.items.find(t => t.id === id);
  const order = intents.find(i => i.actorId === actorId);
  const returning = actor.cargo > 0 && order?.type !== "gather";
  const blockedReason = actor.hp <= 0 ? "倒地" :
    order?.type === "attack" ? "正在战斗" :
    !returning && (actor.hp < (actor.roomId === home ? 75 : 35)) ? "需要恢复" :
    !order ? "没有可采材料" : null;

  // 路上继续去上次的材料点。采完或不再可见时，按分工重新选点。
  const reserved = ctx.world.rooms.find(r => r.id === before?.roomId && r.resources > 0);
  const walking = order?.type === "move" && !returning && !blockedReason;
  const goal = walking && before?.kind === "gather" ? reserved : undefined;
  const roomId = returning ? home : goal?.id ??
    (order?.type === "move" ? order.roomId : actor.roomId);
  const task: TaskDraft = {
    id, actorId, roomId, kind: returning ? "deliver" : "gather",
    priority: returning ? 80 : 50, status: blockedReason ? "blocked" : "running", blockedReason,
  };
  const orders = goal ? intents.map(i =>
    i === order && i.type === "move" ? { ...i, roomId: goal.id } : i) : intents;
  if (before?.actorId === actorId && before.kind === task.kind &&
      before.roomId === roomId && before.status === task.status &&
      before.priority === task.priority && before.blockedReason === blockedReason)
    return { intents: orders };
  return { intents: orders, taskPatches: [{ type: "upsert", task }] };
}`,
      "duties.ts": files["main.ts"],
      "gather.ts": files["gather.ts"],
    },
  };
}
