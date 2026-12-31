import type { Room, State } from "./api";

export type RoomPve = {
  trigger: "resource_pressure" | "research_started" | "time";
  threshold: number;
  spawnAtTick?: number;
};

type Actor = State["actors"][number];
export const isPveGuard = (a: Actor) => a.owner === "pve" && a.role === "guard";

// The trigger persists even during cooldown. Never predict a spawn from it.
export function pveText(language = globalThis.navigator?.language ?? "zh") {
  const en = /^en(-|$)/i.test(language);
  return {
    en,
    escort: en ? "Escort sample" : "护送示例",
    purpose: en
      ? "Our defender escorts the gatherer and scout. On warning both return home; the defender stays to fight."
      : "己方防守员护送采集员和侦察员。预警时两人回据点，防守员留守迎战。",
    separate: en
      ? "Separate draft. Only publishing changes live orders."
      : "示例草稿独立保存，发布后才接管小队。",
    open: en ? "Open escort draft" : "确认切换到护送草稿",
    cancel: en ? "Back to my rules" : "返回我的规则",
    conflict: en
      ? "Draft changed or unreadable. Copy your edits and reopen the editor."
      : "草稿已在其他页面更新或无法读取，请先复制本页修改，再重新打开编辑器。",
    saveFailed: en
      ? "Cannot save the draft. Copy the source before closing."
      : "本地草稿保存失败，请在关闭前复制源码。",
    failed: en
      ? "Cannot save the full draft. Switch cancelled."
      : "完整草稿保存失败，已停止切换。",
    switchTeam: en
      ? "Switch to the separate team draft?"
      : "切换到独立的协作草稿？",
    replace: en ? "Replace the current draft?" : "确认替换当前草稿？",
    detour: en ? "Reroute to stock" : "绕开至材料点",
    confirm: en
      ? "Switch to a squad gathering draft here? Issue the order separately."
      : "确认切换为该点的小队采集草案？仍需下令才生效。",
    plan: en ? "Squad preset · not one unit" : "全队预制计划 · 非单人动作",
    stop: en ? "Stops script" : "下令停用脚本",
    auto: en ? "Auto" : "恢复自动",
    presets: en
      ? { gather: "Gather", expand: "Expand", defend: "Defend" }
      : undefined,
    order: en ? "Issue order" : "下达指令",
  };
}

export function encounter(room: Room, actors: Actor[], language = "zh") {
  const { en } = pveText(language);
  const guard = actors.find(
    (a) => a.roomId === room.id && isPveGuard(a) && a.hp > 0,
  );
  if (guard)
    return {
      kind: "guard",
      label: en
        ? `Guard present · HP ${guard.hp}`
        : `守卫已出现 · 生命 ${guard.hp}`,
      badge: en ? `Guard ♥${guard.hp}` : `守卫 ♥${guard.hp}`,
    };
  const notice = room.pve;
  if (!notice) return;
  const tick = notice.spawnAtTick;
  if (tick != null)
    return {
      kind: "warning",
      label: en
        ? `Warning · guard due on tick ${tick}`
        : `预警 · 守卫将于第 ${tick} 拍出现`,
      badge: en ? `Warning T${tick}` : `预警 第${tick}拍`,
    };
  const conditions = en
    ? {
        resource_pressure: `Warning after ${notice.threshold} gathered across all teams`,
        research_started: "First successful expansion study triggers a warning",
        time: "Warning at conflict start and after cooldown",
      }
    : {
        resource_pressure: `全场累计采出 ${notice.threshold} 份触发守卫预警`,
        research_started: "扩张期首次研读成功触发守卫预警",
        time: "进入冲突期和冷却结束时触发守卫预警",
      };
  return { kind: "risk", label: conditions[notice.trigger], badge: "" };
}

// Suggest a different supply target, not a guaranteed safe path.
export function alternateStock({ rooms, actors, player }: State) {
  const home = rooms.find((r) => r.id === player.home);
  if (!home) return;
  const distance = (r: Room) => {
    const q = r.q - home.q,
      s = r.r - home.r;
    return Math.max(Math.abs(q), Math.abs(s), Math.abs(q + s));
  };
  return rooms
    .filter(
      (r) =>
        r.kind === "resource" &&
        !r.pve &&
        r.resources > 0 &&
        (!r.owner || r.owner === player.id) &&
        !actors.some(
          (a) => a.roomId === r.id && a.hp > 0 && a.owner !== player.id,
        ),
    )
    .sort((a, b) => distance(a) - distance(b) || b.resources - a.resources)[0];
}
