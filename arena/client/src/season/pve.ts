import type { Room, State } from "./api";

export type RoomPve = {
  trigger: "resource_pressure" | "research_started" | "time";
  threshold: number;
  spawnAtTick?: number;
};

type Actor = State["actors"][number];
export const isPveGuard = (a: Actor) => a.owner === "pve" && a.role === "guard";

// The trigger persists even during cooldown. Never predict a spawn from it.
export function encounter(room: Room, actors: Actor[]) {
  const guard = actors.find(
    (a) => a.roomId === room.id && isPveGuard(a) && a.hp > 0,
  );
  if (guard)
    return {
      kind: "guard",
      label: `守卫 · 生命 ${guard.hp}`,
      badge: `守卫 ♥${guard.hp}`,
    };
  const notice = room.pve;
  if (!notice) return;
  const tick = notice.spawnAtTick;
  if (tick != null)
    return {
      kind: "warning",
      label: `预警 · 第 ${tick} 拍出现守卫`,
      badge: `预警 第${tick}拍`,
    };
  const conditions = {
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
