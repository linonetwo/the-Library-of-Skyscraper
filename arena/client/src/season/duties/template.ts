import type { Plan, Project } from "../api";
import type { SavedProject } from "../project";
import { example } from "../example.ts";

export const roles = ["gatherer", "guard", "scout"] as const;
export type Duties = Record<(typeof roles)[number], Plan["preset"]> & {
  target: string | null;
};
export const defaults: Duties = {
  gatherer: "gather",
  guard: "defend",
  scout: "expand",
  target: null,
};

// Never infer duties from a comment or from an edited project.
export function readDuties(project?: SavedProject | null): Duties | undefined {
  const files = project?.files;
  if (
    !files ||
    (project?.entry ?? "main.ts") !== "main.ts" ||
    Object.keys(files).length !== 2 ||
    files["gather.ts"] !== example
  )
    return;
  const json = files["main.ts"]?.match(/^const jobs: Duties = (.+);$/m)?.[1];
  if (!json) return;
  try {
    const jobs: Duties = JSON.parse(json);
    if (
      !roles.every((role) => ["gather", "defend", "expand"].includes(jobs[role])) ||
      !(jobs.target === null || typeof jobs.target === "string")
    )
      return;
    if (files["main.ts"] === template(jobs).files["main.ts"]) return jobs;
  } catch {
    // A hand-written project is still valid TypeScript.
  }
}

export function template({ gatherer, guard, scout, target }: Duties): Project {
  const config = JSON.stringify({ gatherer, guard, scout, target });
  return {
    entry: "main.ts",
    files: {
      "gather.ts": example,
      "main.ts": `import type { ActionIntentDraft, RuleContext, RuleDecisionResult } from "@skyscraper/arena-script-sdk";
import { decide as gather } from "./gather";

// 采集、防守、侦察的分工。target 只用于扩张，null 表示自动。
type Role = RuleContext["squad"]["actors"][number]["role"];
type Duties = Record<Role, "gather" | "defend" | "expand"> & { target: string | null };
const jobs: Duties = ${config};

export function decide(ctx: RuleContext): RuleDecisionResult {
  const { world, squad } = ctx;
  const { home, objective } = ctx.player as RuleContext["player"] & {
    home: string; objective?: { phase: string } | null;
  };
  const base = world.rooms.find(r => r.id === home)!;
  type Room = typeof world.rooms[number];
  function distance(r: Room) {
    const q = r.q - base.q, s = r.r - base.r;
    return Math.max(Math.abs(q), Math.abs(s), Math.abs(q + s));
  }
  // 自动只占附近的书架和材料点。指定位置占下后留守。
  const nearby = world.rooms.filter(r => r.owner !== ctx.player.id &&
    ["shelf", "resource"].includes(r.kind) && distance(r) <= 3);
  const rank = (r: Room) => (String(r.kind) === "shelf" ? 0 : 4) + distance(r);
  nearby.sort((a, b) => rank(a) - rank(b));
  const target = world.rooms.find(r => r.id === jobs.target && r.kind !== "base" &&
    (String(r.kind) !== "core" || objective?.phase === "conflict"));
  const intents: ActionIntentDraft[] = [];
  const workers: typeof squad.actors[number][] = [];
  for (const a of squad.actors) {
    if (a.hp <= 0) continue;
    const actorId = a.id, here = a.roomId, job = jobs[a.role];
    const enemy = world.actors.find(b => b.roomId === here && b.owner !== a.owner && b.hp > 0);
    if (here === home && a.cargo > 0) {
      intents.push({ type: "deliver", actorId, priority: 90 });
    } else if (a.hp < (here === home ? 75 : 35)) {
      if (here !== home) intents.push({ type: "move", actorId, roomId: home, priority: 90 });
    } else if (enemy) {
      intents.push({ type: "attack", actorId, targetId: enemy.id, priority: 80 });
    } else if (job === "gather") {
      workers.push(a);
    } else if (a.cargo > 0 || job === "defend") {
      if (here !== home) intents.push({ type: "move", actorId, roomId: home, priority: 70 });
    } else {
      const goal = target ?? nearby.shift();
      if (!goal) continue;
      if (here !== goal.id) intents.push({ type: "move", actorId, roomId: goal.id, priority: 40 });
      else if (goal.owner !== a.owner) intents.push({ type: "claim", actorId, roomId: here, priority: 50 });
    }
  }
  // 一起分配本拍余量，不沿用之前全队预制的指定地点。
  const player = { ...ctx.player, plan: { target: null } };
  const orders = gather({ ...ctx, player, squad: { actors: workers } });
  return { intents: [...intents, ...orders.intents] };
}`,
    },
  };
}
